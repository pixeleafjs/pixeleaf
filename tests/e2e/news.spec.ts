import { expect, test } from "@playwright/test";

const news = "http://127.0.0.1:4173/news/";

test("News opens slide 3, returns slide 4 to the article and restores scroll and focus", async ({
  page,
}) => {
  await page.goto(news + "?edition=morning");
  const article = page.locator(".pl-news-story");
  const open = article.getByRole("button", { name: "Open lightbox" });
  await expect(article.locator(".pl-news-count")).toHaveText("03 / 12");
  await open.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const top = await page.evaluate(() => scrollY);
  await open.click();
  const modal = page.getByRole("dialog");
  await expect(modal.locator(".pl-news-count")).toHaveText("03 / 12");
  await expect(page).toHaveURL(news + "?edition=morning&newsPhoto=Iceland10");
  await modal.getByLabel("Next photo").click();
  await expect(modal.locator(".pl-news-count")).toHaveText("04 / 12");
  await expect(modal.locator(".pl-news-caption")).toContainText("Sample credit");
  await expect(page).toHaveURL(news + "?edition=morning&newsPhoto=Waterfall13");
  await modal.getByLabel("Back to article").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(news + "?edition=morning");
  await expect(open).toBeFocused();
  await expect(article.locator(".pl-news-count")).toHaveText("04 / 12");
  await expect(article.locator("[aria-current=true]")).toHaveAttribute("data-index", "3");
  await expect(article.locator("figcaption")).toContainText("Sample credit");
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await page.goForward();
  await expect(modal.locator(".pl-news-count")).toHaveText("04 / 12");
  await page.keyboard.press("ArrowRight");
  await expect(modal.locator(".pl-news-count")).toHaveText("05 / 12");
  await page.goBack();
  await expect(article.locator(".pl-news-count")).toHaveText("05 / 12");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("News direct photo links survive reload, update on playback and ignore invalid IDs", async ({
  page,
}) => {
  await page.goto(news + "?newsPhoto=unknown#headless-news");
  await expect(page.locator(".pl-news-story .pl-news-count")).toHaveText("03 / 12");
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.goto(news + "?newsPhoto=Waterfall13#headless-news");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".pl-news-count")).toHaveText("04 / 12");
  await page.reload();
  await expect(dialog.locator(".pl-news-count")).toHaveText("04 / 12");
  const length = await page.evaluate(() => history.length);
  await dialog.getByLabel("Play slideshow").click();
  await expect(dialog.locator(".pl-news-time")).toBeVisible();
  await expect(dialog.locator(".pl-news-count")).toHaveText("05 / 12", { timeout: 9000 });
  await dialog.getByLabel("Pause slideshow").click();
  expect(await page.evaluate(() => history.length)).toBe(length);
  await dialog.getByLabel("Share", { exact: true }).click();
  await expect(dialog.getByLabel("Share link")).toHaveValue(
    news + "?newsPhoto=Waterfall28#headless-news",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(news + "#headless-news");
  await expect(page.locator(".pl-news-story .pl-news-count")).toHaveText("05 / 12");
  await expect(page.getByLabel("Open lightbox")).toBeFocused();
});

test("News thumbnails, main photo, Fit and long stories stay operable at double text size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(news);
  await page.addStyleTag({ content: "html { font-size: 200% }" });
  const article = page.locator(".pl-news-story");
  await article.getByLabel("Go to slide 6", { exact: true }).click();
  await expect(article.locator(".pl-news-count")).toHaveText("06 / 12");
  await article.locator(".pl-news-frame").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".pl-news-caption")).toContainText("Test contributor");
  const caption = dialog.locator(".pl-news-caption");
  await caption.focus();
  await page.keyboard.press("End");
  await expect.poll(() => caption.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await dialog.getByLabel("More actions").click();
  await dialog.getByLabel(/View at 1:1/).click();
  await expect(dialog.locator(".pl-news-level")).toHaveText("100%");
  await dialog.locator(".pl-news-level").click();
  await expect(dialog.getByLabel(/View at 1:1/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog.getByLabel("More actions")).toBeFocused();
  await dialog.getByLabel("Thumbnails").click();
  await expect(dialog.locator(".pl-news-strip")).toBeHidden();
  await dialog.getByLabel("Next photo").click();
  await expect(dialog.locator(".pl-news-count")).toHaveText("07 / 12");
  expect(await caption.evaluate((element) => element.scrollTop)).toBe(0);
  for (const size of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() => dialog.locator(".pl-news-bar").evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
    await expect(dialog.getByLabel("Close gallery")).toBeInViewport();
  }
  await dialog.getByLabel("Close gallery").click();
  await expect(article.locator(".pl-news-frame")).toBeFocused();
});
test("News keeps all full image links without JavaScript", async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    await page.goto(news);
    await expect(page.locator(".pl-news-strip a[href$='.webp']")).toHaveCount(12);
    await page.locator(".pl-news-cover").click();
    await expect(page).toHaveURL(/photos\/Iceland10\.webp$/);
  } finally {
    await page.close();
  }
});
