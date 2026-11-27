import { loadPyodide } from "./py/pyodide.mjs";
const emit = self.postMessage.bind(self);
self.onmessage = async ({ data }) => {
  let text = "",
    used = 0,
    truncated = false;
  const append = (line) => {
    const value = String(line) + "\n";
    for (const char of value) {
      const size = new TextEncoder().encode(char).byteLength;
      if (used + size > 60000) {
        truncated = true;
        break;
      }
      text += char;
      used += size;
    }
  };
  try {
    const py = await loadPyodide({
      indexURL: new URL("./py/", self.location.href).href,
      stdout: append,
      stderr: append,
      stdin: () => null,
    });
    const safeFile =
      typeof data.filename === "string" &&
      /^[a-z0-9_-]{1,40}\.csv$/.test(data.filename)
        ? data.filename
        : "strategies.csv";
    py.FS.writeFile("/" + safeFile, data.csv);
    emit({ type: "computing" });
    const value = await py.runPythonAsync(data.code);
    value?.destroy?.();
    emit({ type: "result", result: { kind: "text", text, truncated } });
  } catch (e) {
    emit({ type: "error", error: String(e.message || e).slice(0, 4000) });
  }
};
