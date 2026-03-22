const puppeteer = require("puppeteer-core");
const express = require("express");
const dotenv = require("dotenv");

dotenv.config();

const app = express();

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

app.use(express.json());

const visit = async (id) => {
  let browser;

  try {
    browser = await puppeteer.launch({
      headless: "new",
      executablePath: "/usr/bin/chromium",
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--js-flags=--noexpose_wasm,--jitless",
        "--no-default-browser-check",
      ],
    });

    let page = await browser.newPage();

    await page.goto(`http://web:3000/login`, {
      timeout: 5000,
      waitUntil: "domcontentloaded",
    });

    await page.evaluate(
      (ADMIN_USERNAME, ADMIN_PASSWORD) => {
        document.querySelector("#username").value = ADMIN_USERNAME;
        document.querySelector("#password").value = ADMIN_PASSWORD;
        document.querySelector("#submitBtn").click();
      },
      ADMIN_USERNAME,
      ADMIN_PASSWORD
    );

    await page.waitForNavigation({
      timeout: 5000,
      waitUntil: "domcontentloaded",
    });

    await page.waitForTimeout(2000);

    await page.goto(`http://web:3000/memo/${id}`, {
      timeout: 5000,
      waitUntil: "domcontentloaded",
    });

    await page.waitForTimeout(10_000);

    await page.close();
    await browser.close();

    browser = null;
  } catch (err) {
    console.log("Bot error:", err);
  } finally {
    if (browser) await browser.close();
  }
};

app.get("/", async (req, res) => {
  res.sendFile(__dirname + "/index.html");
});

app.post("/visit", async (req, res) => {
  let id = Math.max(1, Number(req.body.id));

  if (typeof id !== "number") {
    return res.status(400).json({ error: "Invalid id or timeout" });
  }

  await visit(id);

  res.status(200).json({ message: "Bot visited memo" });
});

app.listen(8000, async () => {
  console.log("Bot is running on port 8000");
});
