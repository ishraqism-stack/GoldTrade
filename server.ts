import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLiveTickToCandles,
  applySpotBasisOffset,
  buildLiveH4FromH1,
  parseBinanceKlines,
  parseSwissquoteXauUsd,
  parseYahooChartCandles,
  type LiveMarketBootstrap,
  type LiveSpotQuote
} from './src/engine/liveMarketParser.ts';
import type { Candle, Timeframe } from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Hardcoded allowlisted institutional market data endpoints (prevents SSRF)
const SWISSQUOTE_XAU_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';
const YAHOO_GCF_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F';
const BINANCE_PAXG_BASE = 'https://api.binance.com/api/v3/klines';

const VALID_TIMEFRAMES = new Set<Timeframe>(['M15', 'H1', 'H4', 'D1', 'W1']);

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; AurumStructure/1.0)',
  Accept: 'application/json'
};

// Short-TTL in-memory server caches to keep responses fast and polite to upstream feeds
let quoteCache: { data: LiveSpotQuote; expiresAt: number } | null = null;
let bootstrapCache: { data: LiveMarketBootstrap; expiresAt: number } | null = null;

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const res = await fetch(url, {
    headers: FETCH_HEADERS,
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchLiveSpotQuote(): Promise<LiveSpotQuote> {
  const now = Date.now();
  if (quoteCache && quoteCache.expiresAt > now) {
    return quoteCache.data;
  }

  try {
    const json = await fetchJsonWithTimeout(SWISSQUOTE_XAU_URL, 5500);
    const parsed = parseSwissquoteXauUsd(json);
    if (parsed) {
      quoteCache = { data: parsed, expiresAt: now + 2000 };
      return parsed;
    }
  } catch {
    // Fall through to Binance PAXG live gold ticker fallback
  }

  // Fallback live spot price from Binance PAXGUSDT orderbook ticker
  const book = (await fetchJsonWithTimeout(
    'https://api.binance.com/api/v3/ticker/bookTicker?symbol=PAXGUSDT',
    5500
  )) as Record<string, unknown>;
  const bid = Number(book?.bidPrice);
  const ask = Number(book?.askPrice);
  if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 500) {
    const fallbackQuote: LiveSpotQuote = {
      symbol: 'XAUUSD',
      bid: Math.round(bid * 100) / 100,
      ask: Math.round(ask * 100) / 100,
      mid: Math.round(((bid + ask) / 2) * 100) / 100,
      spread: Math.round((ask - bid) * 100) / 100,
      timestamp: now,
      source: 'PAXG Gold Live Feed'
    };
    quoteCache = { data: fallbackQuote, expiresAt: now + 2000 };
    return fallbackQuote;
  }

  if (quoteCache) return quoteCache.data;
  throw new Error('Unable to reach live XAUUSD spot quote feed');
}

async function fetchYahooTimeframes(): Promise<{
  candlesByTf: Record<Timeframe, Candle[]>;
  source: string;
}> {
  const [m15Json, h1Json, d1Json, w1Json] = await Promise.all([
    fetchJsonWithTimeout(`${YAHOO_GCF_BASE}?interval=15m&range=1mo`),
    fetchJsonWithTimeout(`${YAHOO_GCF_BASE}?interval=1h&range=3mo`),
    fetchJsonWithTimeout(`${YAHOO_GCF_BASE}?interval=1d&range=1y`),
    fetchJsonWithTimeout(`${YAHOO_GCF_BASE}?interval=1wk&range=3y`)
  ]);

  const m15 = parseYahooChartCandles(m15Json).slice(-420);
  const h1Full = parseYahooChartCandles(h1Json);
  const h1 = h1Full.slice(-360);
  const h4 = buildLiveH4FromH1(h1Full).slice(-240);
  const d1 = parseYahooChartCandles(d1Json).slice(-220);
  const w1 = parseYahooChartCandles(w1Json).slice(-140);

  if (m15.length < 30 || h1.length < 30 || h4.length < 25 || d1.length < 20) {
    throw new Error('Insufficient Yahoo Gold candle data');
  }

  return {
    candlesByTf: { M15: m15, H1: h1, H4: h4, D1: d1, W1: w1 },
    source: 'COMEX Gold (Spot-Aligned)'
  };
}

async function fetchBinanceGoldTimeframes(): Promise<{
  candlesByTf: Record<Timeframe, Candle[]>;
  source: string;
}> {
  const [m15Json, h1Json, h4Json, d1Json, w1Json] = await Promise.all([
    fetchJsonWithTimeout(`${BINANCE_PAXG_BASE}?symbol=PAXGUSDT&interval=15m&limit=400`),
    fetchJsonWithTimeout(`${BINANCE_PAXG_BASE}?symbol=PAXGUSDT&interval=1h&limit=360`),
    fetchJsonWithTimeout(`${BINANCE_PAXG_BASE}?symbol=PAXGUSDT&interval=4h&limit=240`),
    fetchJsonWithTimeout(`${BINANCE_PAXG_BASE}?symbol=PAXGUSDT&interval=1d&limit=220`),
    fetchJsonWithTimeout(`${BINANCE_PAXG_BASE}?symbol=PAXGUSDT&interval=1w&limit=140`)
  ]);

  return {
    candlesByTf: {
      M15: parseBinanceKlines(m15Json),
      H1: parseBinanceKlines(h1Json),
      H4: parseBinanceKlines(h4Json),
      D1: parseBinanceKlines(d1Json),
      W1: parseBinanceKlines(w1Json)
    },
    source: 'PAXG Gold (Spot-Aligned)'
  };
}

async function getLiveBootstrap(): Promise<LiveMarketBootstrap> {
  const now = Date.now();
  const quote = await fetchLiveSpotQuote();

  if (bootstrapCache && bootstrapCache.expiresAt > now) {
    // Keep cached history fresh with the latest live spot quote tick
    const nowSec = Math.floor(quote.timestamp / 1000);
    const synced: Record<Timeframe, Candle[]> = {
      M15: applyLiveTickToCandles(bootstrapCache.data.candlesByTf.M15, quote.mid, nowSec, 'M15'),
      H1: applyLiveTickToCandles(bootstrapCache.data.candlesByTf.H1, quote.mid, nowSec, 'H1'),
      H4: applyLiveTickToCandles(bootstrapCache.data.candlesByTf.H4, quote.mid, nowSec, 'H4'),
      D1: applyLiveTickToCandles(bootstrapCache.data.candlesByTf.D1, quote.mid, nowSec, 'D1'),
      W1: applyLiveTickToCandles(bootstrapCache.data.candlesByTf.W1, quote.mid, nowSec, 'W1')
    };
    return {
      ...bootstrapCache.data,
      quote,
      candlesByTf: synced
    };
  }

  let rawResult: { candlesByTf: Record<Timeframe, Candle[]>; source: string };
  try {
    rawResult = await fetchYahooTimeframes();
  } catch {
    rawResult = await fetchBinanceGoldTimeframes();
  }

  // Compute live basis offset between candle feed's latest close and real-time Spot XAU/USD
  const latestM15 = rawResult.candlesByTf.M15[rawResult.candlesByTf.M15.length - 1];
  const latestH1 = rawResult.candlesByTf.H1[rawResult.candlesByTf.H1.length - 1];
  const refClose = latestM15?.close ?? latestH1?.close ?? quote.mid;
  const basisOffset = Math.round((refClose - quote.mid) * 100) / 100;

  const nowSec = Math.floor(quote.timestamp / 1000);
  const aligned: Record<Timeframe, Candle[]> = {
    M15: applyLiveTickToCandles(
      applySpotBasisOffset(rawResult.candlesByTf.M15, basisOffset),
      quote.mid,
      nowSec,
      'M15'
    ),
    H1: applyLiveTickToCandles(
      applySpotBasisOffset(rawResult.candlesByTf.H1, basisOffset),
      quote.mid,
      nowSec,
      'H1'
    ),
    H4: applyLiveTickToCandles(
      applySpotBasisOffset(rawResult.candlesByTf.H4, basisOffset),
      quote.mid,
      nowSec,
      'H4'
    ),
    D1: applyLiveTickToCandles(
      applySpotBasisOffset(rawResult.candlesByTf.D1, basisOffset),
      quote.mid,
      nowSec,
      'D1'
    ),
    W1: applyLiveTickToCandles(
      applySpotBasisOffset(rawResult.candlesByTf.W1, basisOffset),
      quote.mid,
      nowSec,
      'W1'
    )
  };

  const payload: LiveMarketBootstrap = {
    symbol: 'XAUUSD',
    quote,
    basisOffset,
    candlesByTf: aligned,
    candleSource: rawResult.source,
    fetchedAt: now
  };

  bootstrapCache = { data: payload, expiresAt: now + 30_000 };
  return payload;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Live real-time XAU/USD spot Bid/Ask/Mid quote endpoint
  app.get('/api/xauusd/quote', async (_req, res) => {
    try {
      const quote = await fetchLiveSpotQuote();
      res.setHeader('Cache-Control', 'no-store');
      res.json(quote);
    } catch {
      res.status(503).json({ error: 'Live XAUUSD quote temporarily unavailable' });
    }
  });

  // Live multi-timeframe XAU/USD OHLCV bootstrap endpoint
  app.get('/api/xauusd/bootstrap', async (_req, res) => {
    try {
      const data = await getLiveBootstrap();
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch {
      res.status(503).json({ error: 'Live XAUUSD market candles temporarily unavailable' });
    }
  });

  // Single-timeframe validated endpoint
  app.get('/api/xauusd/candles', async (req, res) => {
    const tfParam = String(req.query.tf || 'H4').toUpperCase() as Timeframe;
    if (!VALID_TIMEFRAMES.has(tfParam)) {
      res.status(400).json({ error: 'Invalid timeframe. Allowed: M15, H1, H4, D1, W1' });
      return;
    }
    try {
      const data = await getLiveBootstrap();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        symbol: 'XAUUSD',
        timeframe: tfParam,
        quote: data.quote,
        candles: data.candlesByTf[tfParam],
        candleSource: data.candleSource,
        fetchedAt: data.fetchedAt
      });
    } catch {
      res.status(503).json({ error: 'Live XAUUSD candles temporarily unavailable' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aurum Structure XAUUSD live server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
