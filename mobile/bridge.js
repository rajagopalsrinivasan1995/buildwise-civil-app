(() => {
  "use strict";
  const capacitor = window.Capacitor;
  if (!capacitor?.isNativePlatform()) return;

  function readBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function shareFile(blob, filename) {
    const { Filesystem, Share } = capacitor.Plugins;
    const path = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
    const data = await readBase64(blob);
    const { uri } = await Filesystem.writeFile({ path, data, directory: "CACHE" });
    await Share.share({ title: path, files: [uri] });
  }

  async function printPage(name, frameDocument) {
    const { Printer } = capacitor.Plugins;
    if (!frameDocument) return Printer.printWebView({ name });

    const copy = frameDocument.documentElement.cloneNode(true);
    copy.querySelectorAll("script").forEach(script => script.remove());
    await Promise.all(Array.from(copy.querySelectorAll('link[rel="stylesheet"]'), async link => {
      const url = new URL(link.getAttribute("href"), frameDocument.baseURI);
      const response = await fetch(url);
      if (!response.ok) throw new Error("Could not load the print stylesheet.");
      const style = frameDocument.createElement("style");
      style.textContent = await response.text();
      link.replaceWith(style);
    }));
    return Printer.printHtml({ name, html: `<!doctype html>${copy.outerHTML}` });
  }

  window.BuildwiseMobile = { shareFile, printPage };
})();
