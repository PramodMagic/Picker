const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
  await p.route("**/i-bosity-com.oss-cn-hongkong.aliyuncs.com/**", (r) => r.request().url().includes("_1_") || r.request().url().includes("_2_") ? r.fulfill({ body: png, contentType: "image/png" }) : r.fulfill({ status: 404 }));
  await p.goto("http://localhost:3000");
  await p.fill("#lid", "admin"); await p.fill("#lpw", "admin123"); await p.click("[data-act=login]");
  await p.waitForSelector("#ufile");
  await p.setInputFiles("#ufile", "/tmp/sample.csv"); await p.waitForSelector("[data-act=uploadlist]"); await p.fill("#uwh", "W1"); await p.click("[data-act=uploadlist]"); await p.waitForSelector(".item");
  await p.click("[data-t=users]"); await p.fill("#u_id", "ram01"); await p.fill("#u_name", "Ram"); await p.fill("#u_pw", "1234"); await p.click("[data-act=usersave]"); await p.waitForSelector(".item");
  await p.click("[data-act=logout]");
  await p.fill("#lid", "ram01"); await p.fill("#lpw", "1234"); await p.click("[data-act=login]");
  await p.waitForSelector("[data-act=openlist]"); await p.click("[data-act=openlist]"); await p.waitForSelector("#binfilter");
  await p.fill("#binman", "A-01"); await p.click("[data-act=binmanual]"); await p.waitForSelector("#skutext");
  await p.click("#skutext"); await p.waitForSelector("#photobox img");
  console.log("images shown:", await p.locator("#photobox img").count());
  await p.screenshot({ path: "/tmp/shots/photo.png" });
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
