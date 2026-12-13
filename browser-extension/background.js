const MENU_ID = 'visualize-otlp-selection';
const VIEWER_BASE = 'https://otlpview.pages.dev/';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Visualize Trace JSON in OTLP Viewer',
    contexts: ['selection'],
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === MENU_ID && info.selectionText) {
    const trimmed = info.selectionText.trim();
    const url =
      trimmed.length > 0 && trimmed.length <= 16000
        ? `${VIEWER_BASE}#json=${encodeURIComponent(trimmed)}`
        : VIEWER_BASE;
    chrome.tabs.create({ url });
  }
});

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: VIEWER_BASE });
});
