import { test, expect } from "@playwright/test";

const viewports = [
  { width: 320, height: 640 }, { width: 360, height: 800 },
  { width: 390, height: 844 }, { width: 430, height: 932 },
  { width: 720, height: 540 }, { width: 900, height: 700 },
  { width: 1200, height: 800 }, { width: 1440, height: 900 },
];

async function enter(page) {
  await page.goto("/");
  await expect(page.locator(".app-shell")).toBeVisible();
  const gate = page.getByRole("dialog", { name: "DPDP and Privacy Consent" });
  await expect(gate).toBeVisible();
  const accept = gate.getByRole("button", { name: "Accept & Enter LawYours" });
  await expect(accept).toBeDisabled();
  await gate.getByRole("checkbox").check();
  await accept.click();
  await expect(gate).toBeHidden();
  await expect(page.locator(".case-workspace")).toBeVisible();
}
async function navigate(page, phase, name) {
  const drawer = page.getByRole("button", { name: "Open navigation menu" });
  if (await drawer.isVisible()) await drawer.click();
  await page.getByRole("navigation", { name: "Primary Workspace" }).getByRole("button", { name, exact: true }).click();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-workspace", phase);
}
async function fit(page) {
  const overflow = await page.evaluate(() => {
    const main = document.querySelector(".workspace-scroll");
    return { document: document.documentElement.scrollWidth - innerWidth, workspace: main ? main.scrollWidth - main.clientWidth : 0 };
  });
  expect(overflow.document, "page horizontal overflow").toBeLessThanOrEqual(2);
  expect(overflow.workspace, "workspace horizontal overflow").toBeLessThanOrEqual(2);
}
async function capture(page, info, name) {
  const path = info.outputPath(name + ".png");
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: "image/png" });
}

for (const viewport of viewports) {
  for (const theme of ["light", "dark"]) {
    test(`workspaces ${viewport.width}x${viewport.height} ${theme}`, async ({ page }, info) => {
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.setViewportSize(viewport);
      await enter(page);
      await page.getByRole("combobox", { name: "Appearance" }).selectOption(theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator(".case-workspace")).toBeVisible();
      await fit(page);
      await page.getByRole("searchbox", { name: "Find a document" }).fill("synthetic");
      await capture(page, info, "case-files");
      await page.getByRole("searchbox", { name: "Find a document" }).clear();
      const ledger = page.getByRole("tab", { name: /Extraction Ledger/ });
      await ledger.click();
      await fit(page);
      await page.getByRole("tab", { name: /Case Brief Summary/ }).click();
      await fit(page);
      await navigate(page, "calendar", "Hearings & Calendar");
      await fit(page);
      await capture(page, info, "hearings");
      await navigate(page, "draft", "Drafting Studio");
      await page.getByRole("button", { name: "New Blank" }).click();
      const editor = page.getByRole("textbox", { name: "Editable draft document" });
      await expect(editor).toBeVisible();
      await editor.fill("Synthetic legal draft.\n".repeat(60));
      await fit(page);
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(page.locator(".draft-paper")).toContainText("Synthetic legal draft.");
      const scroll = await page.locator(".draft-paper").evaluate(paper => {
        const candidates = [paper.closest(".paper-well"), paper.closest(".workspace-scroll")].filter(Boolean);
        const region = candidates.find(el => el.scrollHeight > el.clientHeight + 5);
        if (!region) return false;
        region.scrollTop = region.scrollHeight;
        const moved = region.scrollTop > 0;
        region.scrollTop = 0;
        return moved;
      });
      expect(scroll, "long draft preview can scroll").toBe(true);
      await fit(page);
      await capture(page, info, "drafting");
      await page.getByRole("button", { name: "Toggle Draft Assistant" }).click();
      const assistant = page.getByRole("dialog", { name: "Draft Assistant" });
      await expect(assistant).toBeVisible();
      await assistant.getByRole("textbox", { name: "Draft Assistant message" }).fill("Synthetic revision request");
      await capture(page, info, "draft-assistant");
      await assistant.getByRole("button", { name: "Close Draft Assistant" }).click();
      await expect(assistant).toBeHidden();
      await navigate(page, "research", "Argument Prep");
      const message = page.getByRole("textbox", { name: "Argument message" });
      await message.fill("Synthetic argument preview");
      await message.press("Enter");
      await expect(page.getByRole("log", { name: "Argument conversation" })).toContainText("Synthetic argument preview");
      await fit(page);
      await capture(page, info, "argument-prep");
      const searchTab = page.getByRole("tab", { name: "Case Law Search" });
      if (await searchTab.isVisible()) await searchTab.click();
      await expect(page.locator(".search-workspace")).toBeVisible();
      await fit(page);
      await capture(page, info, "case-law-search");
      await navigate(page, "engine", "Plan & AI Access");
      await fit(page);
      await navigate(page, "privacy", "Privacy & Sync");
      await fit(page);
      await capture(page, info, "privacy");
      expect(errors).toEqual([]);
    });
  }
}

test("system appearance tracks OS preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await enter(page);
  await page.getByRole("combobox", { name: "Appearance" }).selectOption("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

for (const theme of ["light", "dark"]) {
  test(`website and admin login ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("http://127.0.0.1:4174");
    await expect(page.locator(".hero-title")).toBeVisible();
    await page.getByRole("combobox", { name: "Appearance" }).selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await capture(page, info, "landing");
    await page.goto("http://127.0.0.1:4174/lp/admin-panel/login");
    await expect(page.getByRole("heading", { name: "LawYours Admin Console" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await capture(page, info, "admin-login");
  });
}
