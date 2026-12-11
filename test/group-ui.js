const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  await p.goto("http://localhost:3000");
  await p.fill("#lid", "admin"); await p.fill("#lpw", "admin123"); await p.click("[data-act=login]"); await p.waitForSelector("#ufile");
  await p.setInputFiles("#ufile", "/tmp/two.csv"); await p.waitForSelector("[data-act=uploadlist]"); await p.click("[data-act=uploadlist]"); await p.waitForSelector(".item");
  console.log("cards:", await p.locator("button.item").count());
  await p.screenshot({ path: "/tmp/shots/group-list.png" });
  await p.click("[data-act=opengroup]"); await p.waitForSelector("[data-act=groupdel]");
  console.log("warehouses in group:", await p.locator("button.item").count());
  await p.screenshot({ path: "/tmp/shots/group.png" });
  await p.click("button.item >> nth=0"); await p.waitForSelector("#binfilter");
  await p.click("[data-act=back]"); await p.waitForSelector("[data-act=groupdel]");
  console.log("back to group ok");
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
