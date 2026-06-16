const output = document.getElementById("output");
const stockSymbol = document.getElementById("stock-symbol");
const captureTime = document.getElementById("capture-time");
const copyButton = document.getElementById("copy-button");
const candleCountInput = document.getElementById("range-amount");
const listFormatBtn = document.getElementById("list-format");
const commaFormatBtn = document.getElementById("coma-text-format");
const rawFormatBtn = document.getElementById("no-space-format");
const formatButtons = [listFormatBtn, commaFormatBtn, rawFormatBtn];

let currentFormat = "comma";
let currentCandles = [];

function isTradingViewChartUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.endsWith("tradingview.com") && parsed.pathname.startsWith("/chart");
  } catch {
    return false;
  }
}

function formatCaptureTime() {
  const now = new Date();
  const time = now.toLocaleTimeString("en-GB", { hour12: false });
  const date = now
    .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    .toLowerCase();
  const offsetMinutes = -now.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const hours = Math.floor(absOffset / 60);
  const minutes = absOffset % 60;
  const timezone = minutes
    ? `UTC${sign}${hours}:${String(minutes).padStart(2, "0")}`
    : `UTC${sign}${hours}`;

  return `${time} ${date} ${timezone}`;
}

function updateLiveTime() {
  captureTime.textContent = formatCaptureTime();
}

function startLiveClock() {
  updateLiveTime();
  setInterval(updateLiveTime, 1000);
}

function formatCandleComma(candle) {
  return `${candle.dateTime} [O:${candle.o}, H:${candle.h}, L:${candle.l}, C:${candle.c}] (ch:${candle.ch}, chp:${candle.chp}, v:${candle.v})`;
}

function formatCandleRaw(candle) {
  return `${candle.dateTime}[O:${candle.o},H:${candle.h},L:${candle.l},C:${candle.c}](ch:${candle.ch},chp:${candle.chp},v:${candle.v})`;
}

function formatCandles(candles, format) {
  if (!candles.length) return "";

  switch (format) {
    case "list":
      return candles.map((candle, index) => `${index + 1}. ${formatCandleComma(candle)}`).join("\n");
    case "raw":
      return candles.map(formatCandleRaw).join(",");
    case "comma":
    default:
      return candles.map(formatCandleComma).join(", ");
  }
}

function setActiveFormatButton(format) {
  formatButtons.forEach((button) => {
    button.classList.toggle("format-active", button.dataset.format === format);
  });
}

function renderOutput() {
  if (!currentCandles.length) return;
  output.textContent = formatCandles(currentCandles, currentFormat);
  output.classList.remove("empty");
}

function setFormat(format) {
  currentFormat = format;
  setActiveFormatButton(format);
  renderOutput();
}

async function fetchCandles(tabId) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: (count) =>
      typeof window.__cthGetResult === "function" ? window.__cthGetResult(count) : null,
    args: [candleCountInput.value],
  });

  return result?.result;
}

async function loadInterceptedResult() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id || !isTradingViewChartUrl(tab.url || "")) {
    stockSymbol.textContent = "—";
    output.textContent = "Open a TradingView chart page.";
    output.classList.add("empty");
    currentCandles = [];
    return;
  }

  try {
    const data = await fetchCandles(tab.id);

    if (!data) {
      stockSymbol.textContent = "—";
      output.textContent = "No intercepted data yet.\n\nRefresh the TradingView tab first.";
      output.classList.add("empty");
      currentCandles = [];
      return;
    }

    stockSymbol.textContent = data.stockName || data.symbol || "—";

    if (data.error) {
      output.textContent = data.error;
      output.classList.add("empty");
      currentCandles = [];
      return;
    }

    currentCandles = data.candles || [];
    renderOutput();
  } catch {
    stockSymbol.textContent = "—";
    output.textContent = "Could not read intercepted data.\n\nRefresh the TradingView tab and try again.";
    output.classList.add("empty");
    currentCandles = [];
  }
}

async function copyOutput() {
  const text = formatCandles(currentCandles, currentFormat);
  if (!text) return;

  await navigator.clipboard.writeText(text);
  const originalText = copyButton.textContent;
  copyButton.textContent = "Copied";
  setTimeout(() => {
    copyButton.textContent = originalText;
  }, 1000);
}

listFormatBtn.dataset.format = "list";
commaFormatBtn.dataset.format = "comma";
rawFormatBtn.dataset.format = "raw";

listFormatBtn.addEventListener("click", () => setFormat("list"));
commaFormatBtn.addEventListener("click", () => setFormat("comma"));
rawFormatBtn.addEventListener("click", () => setFormat("raw"));
copyButton.addEventListener("click", copyOutput);
candleCountInput.addEventListener("change", loadInterceptedResult);
candleCountInput.addEventListener("input", loadInterceptedResult);

setActiveFormatButton(currentFormat);
startLiveClock();
loadInterceptedResult();
