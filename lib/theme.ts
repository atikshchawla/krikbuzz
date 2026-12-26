const key = "krikbuzz-theme";

// Runs in the document head before React loads. Keep the offline shell in sync.
export const themeScript = `
  try {
    const theme = localStorage.getItem("${key}");
    if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
  } catch {}
`;

type ThemeBrowser = {
  document: { documentElement: { dataset: DOMStringMap } };
  localStorage: Storage;
};

export function chooseTheme(value: string, browser: ThemeBrowser = window) {
  const { dataset } = browser.document.documentElement;
  if (value === "light" || value === "dark") dataset.theme = value;
  else delete dataset.theme;

  try {
    if (dataset.theme) browser.localStorage.setItem(key, dataset.theme);
    else browser.localStorage.removeItem(key);
  } catch {
    // Keep the selection for this document when persistence is unavailable.
  }
}
