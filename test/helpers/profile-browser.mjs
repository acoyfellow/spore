import assert from "node:assert/strict";
import { chromium } from "playwright-core";

export async function checkProfileNavigation({ origin, prepare, handle, owner, name, readme, mobile }) {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 },
      hasTouch: mobile,
      isMobile: mobile,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(12_000);
    if (prepare) {await prepare(page);}
    const profileUrl = origin + "/" + handle;
    const repoPath = "/" + owner + "/" + name;
    const repoUrl = origin + repoPath;
    const links = page.getByRole("link", { name, exact: true });
    const checkProfile = async () => {
      await page.getByText("@" + handle, { exact: true }).first().waitFor();
      await links.first().waitFor();
      assert.equal(page.url(), profileUrl);
      for (const link of await links.all()) {
        assert.equal(await link.getAttribute("href"), repoPath);
      }
    };
    const checkRepo = async () => {
      const shell = page.locator('[data-spore-shell="' + name + '"]');
      await shell.waitFor();
      assert.equal(page.url(), repoUrl);
      const path = shell.getByRole("navigation", { name: "Repository path" });
      assert.equal(await path.locator(".sp-shell-owner").innerText(), owner);
      await shell.getByText(readme, { exact: false }).first().waitFor();
      assert.equal(page.url(), repoUrl);
    };
    const response = await page.goto(profileUrl, { waitUntil: "domcontentloaded" });
    assert.equal(response.status(), 200);
    await checkProfile();
    const documentId = await page.evaluate(() => performance.timeOrigin);
    if (mobile) {await links.last().tap();}
    else {await links.last().click();}
    await checkRepo();
    assert.equal(await page.evaluate(() => performance.timeOrigin), documentId, "click must use client navigation");
    const refreshed = await page.reload({ waitUntil: "domcontentloaded" });
    assert.equal(refreshed.status(), 200);
    await checkRepo();
    await page.goBack({ waitUntil: "domcontentloaded" });
    await checkProfile();
    return { mobile, profileUrl, repoUrl, owner, name, readme, reload: refreshed.status(), back: page.url() };
  } finally {
    await browser.close();
  }
}
