import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const projectRoot = new URL('../', import.meta.url);
const pageUrl = 'http://127.0.0.1:4173/index.html';

let browser;
let server;

function waitForServer(url, attempts = 40) {
  return new Promise((resolve, reject) => {
    const check = (remaining) => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve();
      });

      request.on('error', () => {
        if (remaining <= 1) {
          reject(new Error(`Static server did not start at ${url}`));
          return;
        }
        setTimeout(() => check(remaining - 1), 100);
      });
    };

    check(attempts);
  });
}

async function openPlayer(viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const pageErrors = [];
  const badResponses = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) {
      badResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });
  return { page, pageErrors, badResponses };
}

before(async () => {
  server = spawn(
    'python3',
    ['-m', 'http.server', '4173', '--bind', '127.0.0.1'],
    {
      cwd: projectRoot,
      stdio: 'ignore',
    },
  );
  await waitForServer('http://127.0.0.1:4173/');
  browser = await chromium.launch({
    executablePath:
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
});

after(async () => {
  await browser?.close();
  server?.kill('SIGTERM');
});

test('single HTML page exists', () => {
  assert.equal(
    existsSync(new URL('../index.html', import.meta.url)),
    true,
    'index.html should exist at the project root',
  );
});

test('video declares cross-device inline autoplay attributes', async () => {
  const { page, pageErrors, badResponses } = await openPlayer();
  const video = page.locator('#video');

  await assert.doesNotReject(() => video.waitFor({ state: 'attached' }));

  const contract = await video.evaluate((element) => ({
    autoplay: element.hasAttribute('autoplay'),
    mutedAttribute: element.hasAttribute('muted'),
    mutedProperty: element.muted,
    playsinline: element.hasAttribute('playsinline'),
    webkitPlaysinline: element.hasAttribute('webkit-playsinline'),
    x5Playsinline: element.hasAttribute('x5-playsinline'),
    x5PlayerType: element.getAttribute('x5-video-player-type'),
    src: element.getAttribute('src'),
  }));

  assert.deepEqual(contract, {
    autoplay: true,
    mutedAttribute: true,
    mutedProperty: true,
    playsinline: true,
    webkitPlaysinline: true,
    x5Playsinline: true,
    x5PlayerType: 'h5-page',
    src: './big_buck_bunny.mp4',
  });
  await page.waitForTimeout(100);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(badResponses, []);
  await page.close();
});

test('player remains in document flow and never requests fullscreen', async () => {
  const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(
    source,
    /requestFullscreen|webkitEnterFullscreen|position\s*:\s*fixed/i,
  );

  const { page } = await openPlayer();
  const layout = await page.locator('.player-card').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const heading = document.querySelector('h1');
    const headingStyle = getComputedStyle(heading);
    const headingRect = heading.getBoundingClientRect();
    return {
      position: getComputedStyle(element).position,
      top: rect.top,
      width: rect.width,
      viewportWidth: window.innerWidth,
      headingHeight: headingRect.height,
      headingLineHeight: Number.parseFloat(headingStyle.lineHeight),
    };
  });

  assert.notEqual(layout.position, 'fixed');
  assert.ok(layout.top > 0);
  assert.ok(layout.width < layout.viewportWidth);
  assert.ok(
    layout.headingHeight <= layout.headingLineHeight * 1.25,
    'desktop heading should remain on one line',
  );
  await page.close();
});

test('video autoplays muted and can enable sound from a user gesture', async () => {
  const { page, pageErrors } = await openPlayer();
  const card = page.locator('.player-card');

  await page.waitForFunction(() => {
    return document.querySelector('.player-card')?.dataset.playbackState ===
      'playing-muted';
  });
  assert.equal(await page.locator('#video').evaluate((video) => video.muted), true);

  await page.getByRole('button', { name: '开启声音' }).click();
  await assert.doesNotReject(() =>
    card.evaluate((element) => {
      if (element.dataset.playbackState !== 'playing-audible') {
        throw new Error('video did not enter playing-audible state');
      }
    }),
  );
  assert.equal(await page.locator('#video').evaluate((video) => video.muted), false);
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('ended video exposes a replay action', async () => {
  const { page } = await openPlayer();

  await page.waitForFunction(() => {
    return document.querySelector('.player-card')?.dataset.playbackState ===
      'playing-muted';
  });
  await page.locator('#video').evaluate((video) => {
    video.pause();
    video.dispatchEvent(new Event('ended'));
  });
  await page.waitForTimeout(200);
  const replayState = await page.locator('.player-card').evaluate((element) => {
    const button = element.querySelector('#primaryAction');
    const layer = element.querySelector('#actionLayer');
    return {
      state: element.dataset.playbackState,
      buttonText: button.textContent.trim(),
      layerHidden: layer.hidden,
    };
  });

  assert.deepEqual(replayState, {
    state: 'ended',
    buttonText: '重新播放',
    layerHidden: false,
  });
  await page.close();
});

test('mobile viewport keeps the video inline without horizontal overflow', async () => {
  const { page } = await openPlayer({ width: 390, height: 844 });

  await page.waitForFunction(() => {
    return document.querySelector('.player-card')?.dataset.playbackState ===
      'playing-muted';
  });
  const layout = await page.locator('.player-card').evaluate((element) => {
    const cardRect = element.getBoundingClientRect();
    const videoRect = element.querySelector('video').getBoundingClientRect();
    return {
      cardLeft: cardRect.left,
      cardRight: cardRect.right,
      cardTop: cardRect.top,
      cardWidth: cardRect.width,
      videoWidth: videoRect.width,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
    };
  });

  assert.ok(layout.cardTop > 0);
  assert.ok(layout.cardLeft >= 0);
  assert.ok(layout.cardRight <= layout.viewportWidth);
  assert.ok(layout.videoWidth <= layout.cardWidth);
  assert.equal(layout.documentWidth, layout.viewportWidth);
  await page.close();
});
