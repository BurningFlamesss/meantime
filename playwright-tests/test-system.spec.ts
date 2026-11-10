/**
 * E2E suite for the MeanTime web app (TanStack Start) and the extension
 * depiction entrypoint.
 *
 * Covers public routes at desktop and phone widths, redirects for protected
 * routes, and the extension loaded unpacked in Chromium to render its popup
 * and depiction.html pages.
 *
 * Run (web :3000 + API :3001 must be up):
 *   npx playwright test
 */

import { test, expect } from "@playwright/test";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { readFileSync, existsSync } from "node:fs";

const EXTENSION_DIR = resolve("apps/extension/.output/chrome-mv3");

// ---- Web app: public routes ----

const PUBLIC_ROUTES = [
  { path: "/", heading: /Your AI thinks/i },
  { path: "/sign-in", auth: true },
  { path: "/sign-up", auth: true },
  { path: "/privacy", heading: /Privacy/i },
  { path: "/terms", heading: /Terms/i },
  { path: "/resources" },
];

for (const route of PUBLIC_ROUTES) {
  test(`web: ${route.path} renders without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(route.path, { waitUntil: "networkidle" });

    const authVisible = await page.locator(".auth-form, .auth-card").first().isVisible();
    const headingVisible = await page.locator("h1").first().isVisible();
    expect(authVisible || headingVisible, `${route.path} rendered nothing`).toBe(true);

    if (route.heading && !authVisible) {
      await expect(page.locator("h1").first()).toContainText(route.heading);
    }
    // React #418 is a hydration mismatch; it shows up as a page error.
    expect(errors, `${route.path} threw`).toEqual([]);
  });
}

// ---- Web app: protected-route redirects ----

const PROTECTED_ROUTES = ["/dashboard", "/extension", "/insights", "/rewards"];

for (const path of PROTECTED_ROUTES) {
  test(`web: ${path} redirects to /sign-in when unsigned`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 });
  });
}

// ---- Web app: auth form interaction ----

test("web: sign-up rejects short password (native validation)", async ({ page }) => {
  await page.goto("/sign-up");
  await page.fill("#auth-email", `e2e-${Date.now()}@example.com`);
  await page.fill("#auth-password", "short");
  await page.click("button[type=submit]");
  await expect(page).toHaveURL(/\/sign-up/);
});

test("web: sign-in shows error for bad credentials", async ({ page }) => {
  await page.goto("/sign-in");
  await page.fill("#auth-email", `nobody-${Date.now()}@example.com`);
  await page.fill("#auth-password", "wrong-password-123");
  await page.click("button[type=submit]");
  const alert = page.locator('[role="alert"]');
  await expect(alert).toBeVisible({ timeout: 10_000 });
  await expect(alert).toContainText(/incorrect|reach the server/i);
});

// ---- Web app: navigation layout ----

test("web: signed-out nav links to sign-in", async ({ page }) => {
  await page.goto("/");
  const launch = page.locator('[data-testid="nav-launch"]');
  await expect(launch).toBeVisible();
  await expect(launch).toHaveAttribute("href", "/sign-in");
});

// ---- Extension: build artifact integrity ----

test("ext: build artifacts are present and well-formed", () => {
  expect(existsSync(EXTENSION_DIR), "extension build dir exists").toBe(true);
  expect(existsSync(resolve(EXTENSION_DIR, "depiction.html")), "depiction.html built").toBe(true);
  expect(existsSync(resolve(EXTENSION_DIR, "popup.html")), "popup.html built").toBe(true);

  const manifest = JSON.parse(
    readFileSync(resolve(EXTENSION_DIR, "manifest.json"), "utf-8"),
  ) as { permissions?: string[]; web_accessible_resources?: { resources: string[] }[] };

  // Invariant: no new permissions beyond the three approved ones.
  expect([...(manifest.permissions ?? [])].sort()).toEqual(["alarms", "idle", "storage"]);

  // depiction.html must be web-accessible so chrome.tabs.create can open it.
  const war = manifest.web_accessible_resources ?? [];
  expect(war.some((r) => r.resources.includes("depiction.html"))).toBe(true);

  // Popup must contain its root element and auth form ids.
  const popup = readFileSync(resolve(EXTENSION_DIR, "popup.html"), "utf-8");
  expect(popup).toContain('data-testid="extension-popup"');
  expect(popup).toContain('id="auth-view"');
  expect(popup).toContain('id="auth-email"');
  expect(popup).toContain('id="auth-password"');
  expect(popup).toContain("MeanTime");

  // Depiction: workspace root, popup replica, thinking + composer slots.
  const depic = readFileSync(resolve(EXTENSION_DIR, "depiction.html"), "utf-8");
  expect(depic).toContain('data-testid="depiction-workspace"');
  expect(depic).toContain('data-testid="extension-popup"');
  expect(depic).toContain('id="thinking-slot"');
  expect(depic).toContain('id="composer-slot"');
  expect(depic).toContain("EXTENSION DEPICTION");
});

// ---- Extension: loaded unpacked in Chromium ----

test("ext: loads unpacked and renders popup + depiction", async () => {
  test.skip(!existsSync(EXTENSION_DIR), "extension not built");
  test.skip(!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY, "no display for headed Chromium");

  const context = await chromium.launchPersistentContext("", {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
    ],
  });

  try {
    // Wait for the service worker to register — proves Chromium accepted it.
    let worker = context.serviceWorkers().find((w) => w.url().includes("background"));
    if (!worker) {
      worker = await context.waitForEvent("serviceworker", {
        predicate: (w) => w.url().includes("background"),
        timeout: 15_000,
      });
    }
    expect(worker).toBeTruthy();
    const extId = new URL(worker.url()).host;

    const page = await context.newPage();

    // Popup renders (extension origin, MV3 CSP).
    await page.goto(`chrome-extension://${extId}/popup.html`);
    await expect(page.locator('[data-testid="extension-popup"]')).toBeVisible({
      timeout: 10_000,
    });

    // Popup content: auth view by default.
    await expect(page.locator("#auth-view")).toBeVisible({ timeout: 5_000 });
    await expect(page.locator("#auth-email")).toBeVisible();
    await expect(page.locator("#auth-password")).toBeVisible();

    // Depiction page renders its workspace and popup replica.
    await page.goto(`chrome-extension://${extId}/depiction.html`);
    await expect(page.locator('[data-testid="depiction-workspace"]')).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.locator('[data-testid="extension-popup"]')).toBeVisible();
    await expect(page.locator("#thinking-slot")).toBeVisible();
    await expect(page.locator("#composer-slot")).toBeVisible();
  } finally {
    await context.close();
  }
});
