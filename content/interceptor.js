(function () {
  if (window.__cthWsStore) return;

  const MAX_BARS = 50000;

  window.__cthWsStore = {
    bars: new Map(),
    symbol: null,
    currentSymbol: null,
  };

  function formatPrice(value) {
    if (value == null || Number.isNaN(value)) return "0";
    return Number(Number(value).toFixed(8)).toString();
  }

  function formatVolume(value) {
    if (value == null || Number.isNaN(value)) return "0";
    const num = Number(value);
    if (Math.abs(num - Math.round(num)) < 1e-8) return String(Math.round(num));
    return formatPrice(num);
  }

  function formatSigned(value, decimals) {
    if (value == null || Number.isNaN(value)) return "0";
    const num = Number(value.toFixed(decimals));
    const prefix = num > 0 ? "+" : "";
    return `${prefix}${num}`;
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function normalizeSymbol(symbol) {
    return String(symbol || "")
      .trim()
      .toUpperCase();
  }

  function symbolTail(symbol) {
    const parts = normalizeSymbol(symbol).split(":");
    return parts[parts.length - 1] || "";
  }

  function symbolsMatch(a, b) {
    const left = normalizeSymbol(a);
    const right = normalizeSymbol(b);
    if (!left || !right) return false;
    if (left === right) return true;
    return symbolTail(left) === symbolTail(right);
  }

  function getCurrentSymbolFromDOM() {
    const titleButton = document.querySelector(
      '[data-qa-id="title-wrapper legend-source-title"] button'
    );
    const titleText = titleButton?.textContent?.trim();
    if (titleText) return titleText;

    const canvas = document.querySelector('canvas[data-qa-id="pane-top-canvas"]');
    const label = canvas?.getAttribute("aria-label") || "";
    const match = label.match(/Chart for (.+?),/i);
    if (match) return match[1].trim();

    return null;
  }

  function syncCurrentSymbol() {
    const domSymbol = getCurrentSymbolFromDOM();
    if (!domSymbol) return;

    if (window.__cthWsStore.currentSymbol && !symbolsMatch(window.__cthWsStore.currentSymbol, domSymbol)) {
      window.__cthWsStore.bars.clear();
    }

    window.__cthWsStore.currentSymbol = domSymbol;
    window.__cthWsStore.symbol = domSymbol;
  }

  function getIntervalTitleFromDOM() {
    const button = document.querySelector(
      '[data-qa-id="title-wrapper legend-source-interval"] button'
    );
    return button?.textContent?.trim() || null;
  }

  function intervalTitleToSeconds(title) {
    if (!title) return null;

    const monthMatch = title.match(/^(\d+)M$/);
    if (monthMatch) return parseInt(monthMatch[1], 10) * 2592000;

    const weekMatch = title.match(/^(\d+)W$/i);
    if (weekMatch) return parseInt(weekMatch[1], 10) * 604800;

    const dayMatch = title.match(/^(\d+)D$/i);
    if (dayMatch) return parseInt(dayMatch[1], 10) * 86400;

    const hourMatch = title.match(/^(\d+)h$/i);
    if (hourMatch) return parseInt(hourMatch[1], 10) * 3600;

    const minuteMatch = title.match(/^(\d+)m$/);
    if (minuteMatch) return parseInt(minuteMatch[1], 10) * 60;

    if (/^\d+$/.test(title)) return parseInt(title, 10) * 60;

    return null;
  }

  function formatBarDateTime(timestampSeconds, intervalSeconds) {
    const start = new Date(timestampSeconds * 1000);
    const end = new Date((timestampSeconds + intervalSeconds) * 1000);

    const date = `${pad2(start.getDate())}-${pad2(start.getMonth() + 1)}-${start.getFullYear()}`;
    const startTime = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
    const endTime = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;

    return `${date}_${startTime}-${endTime}`;
  }

  function parseSymbolName(raw) {
    if (!raw || typeof raw !== "string") return null;
    if (raw.startsWith("=")) {
      try {
        return JSON.parse(raw.slice(1)).symbol || null;
      } catch {
        return null;
      }
    }
    if (raw.includes(":")) return raw;
    return null;
  }

  function storeBar(timestamp, open, high, low, close, volume) {
    syncCurrentSymbol();
    if (!window.__cthWsStore.currentSymbol) return;
    if (timestamp == null || open == null || high == null || low == null || close == null) return;

    window.__cthWsStore.bars.set(Number(timestamp), {
      o: open,
      h: high,
      l: low,
      c: close,
      v: volume ?? 0,
    });

    if (window.__cthWsStore.bars.size > MAX_BARS) {
      window.__cthWsStore.bars.delete(window.__cthWsStore.bars.keys().next().value);
    }
  }

  function walkSeriesObject(node) {
    if (!node || typeof node !== "object") return;

    if (Array.isArray(node.s)) {
      node.s.forEach((bar) => {
        const v = bar?.v;
        if (!Array.isArray(v) || v.length < 5) return;
        storeBar(v[0], v[1], v[2], v[3], v[4], v[5]);
      });
    }

    Object.values(node).forEach((value) => {
      if (value && typeof value === "object") walkSeriesObject(value);
    });
  }

  function handleIncomingMessage(msg) {
    if (!msg?.m) return;

    syncCurrentSymbol();

    if (msg.m === "du" || msg.m === "timescale_update") {
      walkSeriesObject(msg.p?.[1]);
      return;
    }

    if (msg.m === "qsd") {
      const symbol = parseSymbolName(msg.p?.[1]?.n);
      if (symbol && symbolsMatch(symbol, window.__cthWsStore.currentSymbol)) {
        window.__cthWsStore.symbol = symbol;
      }
      return;
    }

    if (msg.m === "symbol_resolved") {
      const symbol = msg.p?.[2]?.symbol || msg.p?.[2]?.pro_name;
      if (symbol && symbolsMatch(symbol, window.__cthWsStore.currentSymbol)) {
        window.__cthWsStore.symbol = symbol;
      }
    }
  }

  function parseFrames(raw) {
    if (typeof raw !== "string" || !raw.includes("~m~")) return;

    let index = 0;

    while (index < raw.length) {
      if (raw.slice(index, index + 3) !== "~m~") break;

      index += 3;
      const lengthEnd = raw.indexOf("~m~", index);
      if (lengthEnd === -1) break;

      const frameLength = parseInt(raw.slice(index, lengthEnd), 10);
      if (!Number.isFinite(frameLength)) break;

      index = lengthEnd + 3;
      const payload = raw.slice(index, index + frameLength);
      index += frameLength;

      if (payload.startsWith("~h~") || !payload.startsWith("{")) continue;

      try {
        handleIncomingMessage(JSON.parse(payload));
      } catch {
        /* ignore */
      }
    }
  }

  function buildCandleRecord(bar, prevClose, timestamp, intervalSeconds) {
    const ch = prevClose != null ? bar.c - prevClose : bar.c - bar.o;
    const chBase = prevClose != null ? prevClose : bar.o;
    const chp = chBase ? (ch / chBase) * 100 : 0;

    return {
      dateTime: formatBarDateTime(timestamp, intervalSeconds),
      o: formatPrice(bar.o),
      h: formatPrice(bar.h),
      l: formatPrice(bar.l),
      c: formatPrice(bar.c),
      ch: formatSigned(ch, 4),
      chp: `${formatSigned(chp, 2)}%`,
      v: formatVolume(bar.v),
    };
  }

  window.__cthGetResult = function (candleCount) {
    const store = window.__cthWsStore;
    syncCurrentSymbol();

    const intervalTitle = getIntervalTitleFromDOM();
    const intervalSeconds = intervalTitleToSeconds(intervalTitle);
    const symbol = store.currentSymbol || store.symbol || getCurrentSymbolFromDOM() || "";
    const stockName = symbolTail(symbol) || symbol || "—";
    const count = Math.max(1, parseInt(candleCount, 10) || 1);

    if (!store.bars.size) {
      return {
        error: "No data captured yet.\n\nRefresh the TradingView tab, then scroll the chart left to load candles.",
        count: 0,
        symbol,
        stockName,
        resolution: intervalTitle || "",
        candles: [],
      };
    }

    if (!intervalSeconds) {
      return {
        error: "Candles captured, but timeframe not found on chart.\n\nMake sure the interval button (e.g. 1h, 5m) is visible in the legend.",
        count: 0,
        symbol,
        stockName,
        resolution: intervalTitle || "",
        candles: [],
      };
    }

    const allTimes = Array.from(store.bars.keys()).sort((a, b) => a - b);
    const selectedTimes = allTimes.slice(-count);

    let prevClose = null;
    const firstIndex = allTimes.indexOf(selectedTimes[0]);
    if (firstIndex > 0) {
      prevClose = store.bars.get(allTimes[firstIndex - 1]).c;
    }

    const candles = selectedTimes.map((time) => {
      const bar = store.bars.get(time);
      const record = buildCandleRecord(bar, prevClose, time, intervalSeconds);
      prevClose = bar.c;
      return record;
    });

    if (!candles.length) {
      return {
        error: "No candles available.\n\nScroll the chart left to load more history.",
        count: 0,
        symbol,
        stockName,
        resolution: intervalTitle || "",
        candles: [],
      };
    }

    return {
      count: candles.length,
      symbol,
      stockName,
      resolution: intervalTitle || "",
      candles,
    };
  };

  const OriginalWebSocket = window.WebSocket;

  function PatchedWebSocket(url, protocols) {
    const ws =
      protocols === undefined
        ? new OriginalWebSocket(url)
        : new OriginalWebSocket(url, protocols);

    if (String(url).includes("data.tradingview.com")) {
      ws.addEventListener("message", (event) => {
        try {
          parseFrames(event.data);
        } catch {
          /* ignore */
        }
      });
    }

    return ws;
  }

  PatchedWebSocket.prototype = OriginalWebSocket.prototype;
  Object.assign(PatchedWebSocket, OriginalWebSocket);
  window.WebSocket = PatchedWebSocket;
})();
