const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 800 }, acceptDownloads: true })).newPage();
  await p.goto("http://localhost:3000");
  await p.fill("#lid", "admin"); await p.fill("#lpw", "admin123"); await p.click("[data-act=login]"); await p.waitForSelector("#ufile");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("a[href='/pick-list-template.xlsx']")]);
  console.log("template download:", dl.suggestedFilename());
  await p.screenshot({ path: "/tmp/shots/tpl.png" });
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
