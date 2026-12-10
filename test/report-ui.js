const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1280, height: 600 } })).newPage();
  await p.goto("http://localhost:3000");
  await p.fill("#lid", "admin"); await p.fill("#lpw", "admin123"); await p.click("[data-act=login]"); await p.waitForSelector("#ufile");
  await p.setInputFiles("#ufile", "/tmp/sample.csv"); await p.waitForSelector("[data-act=uploadlist]"); await p.fill("#uwh", "225"); await p.click("[data-act=uploadlist]"); await p.waitForSelector(".item");
  await p.click("[data-t=report]"); await p.waitForSelector("table.rt");
  await p.screenshot({ path: "/tmp/shots/report.png" });
  const [dl] = await Promise.all([p.waitForEvent("download").catch(() => null), p.click("[data-act=rtpending]")]);
  console.log("report table ok; download event:", !!dl);
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
