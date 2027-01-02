// Actual mobile modules, with native fetch/UI replaced only at their boundaries.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as core from '../apps/mobile/src/features/weather/core.ts';
import * as places from '../apps/mobile/src/features/weather/places.ts';
const requireMain = createRequire(new URL('../apps/main/package.json', import.meta.url));
const React = requireMain('react');
const { renderToStaticMarkup } = requireMain('react-dom/server');
function load(file, mocks, extra = {}) {
  const source = readFileSync(new URL(`../apps/mobile/${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, require: (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === 'react/jsx-runtime') return requireMain(id);
    throw new Error(`Unexpected module: ${id}`);
  }, AbortController, setTimeout, clearTimeout, Date, console, ...extra });
  return exports;
}
test('weather requests specify units/location and optional air failure does not discard the forecast', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url: new URL(url), options });
    if (url.includes('air-quality')) throw new Error('air endpoint unavailable');
    return { ok: true, json: async () => ({ current: { temperature_2m: 29 } }) };
  };
  const network = load('src/features/weather/forecast.ts', { 'expo/fetch': { fetch }, './core': core, './places': places });
  const result = await network.fetchForecast(core.EPE_TOWN);
  assert.equal(result.current.temperature, 29);
  assert.equal(result.air, null);
  const query = calls[0].url.searchParams;
  for (const [key, expected] of Object.entries({ latitude: '6.584', longitude: '3.983', timezone: 'Africa/Lagos', temperature_unit: 'celsius', wind_speed_unit: 'kmh', precipitation_unit: 'mm', timeformat: 'iso8601' })) assert.equal(query.get(key), expected, key);
  assert.ok(calls.every((call) => call.options.credentials === 'omit' && call.options.signal));
  await assert.rejects(network.fetchForecast({ ...core.EPE_TOWN, longitude: 181 }), /weather_location/);
  assert.equal(calls.length, 2, 'invalid locations never reach the network');
});
test('home fetch rejects bad shapes/HTTP failures and aborts a hung transport at its deadline', async () => {
  let fetch = async () => ({ ok: true, json: async () => ({ current: { temperature_2m: null } }) });
  const timers = new Set();
  const home = load('src/features/weather/queries.ts', { 'expo/fetch': { fetch: (...args) => fetch(...args) }, './core': core }, {
    setTimeout: (fn) => { timers.add(fn); return fn; }, clearTimeout: (fn) => timers.delete(fn),
  });
  await assert.rejects(home.fetchEpeWeather(), /weather_shape/);
  assert.equal(timers.size, 0);
  fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(home.fetchEpeWeather(), /weather_503/);
  fetch = async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  const pending = home.fetchEpeWeather();
  for (const timer of timers) timer();
  await assert.rejects(pending, /aborted/);
  assert.equal(timers.size, 0);
});
test('home card keeps saved state simple without technical metadata or fake measurements', () => {
  const NOW = Date.parse('2026-11-26T13:20:00Z');
  let weather = core.parseEpeWeather({ current: { temperature_2m: 29 } }, NOW);
  const span = ({ children }) => React.createElement('span', null, children);
  const card = load('src/components/content/weather-card.tsx', {
    'react-native': { StyleSheet: { create: (s) => s, hairlineWidth: 1 }, View: span, Pressable: ({ children, accessibilityLabel }) => React.createElement('button', { 'aria-label': accessibilityLabel }, children) },
    'expo-router': { router: { push() {} } }, '@tanstack/react-query': { useQuery: () => ({ data: weather }) },
    '@expo/vector-icons': { Ionicons: () => null }, '../../theme': { colors: {}, radius: {}, spacing: {} }, '../ui/text': { AppText: span },
    '../../features/weather/core': core, '../../features/weather/use-weather-clock': { useWeatherClock: () => NOW },
    '../../features/weather/queries': { describeWeather: core.describeWeather, fetchEpeWeather() {} },
  });
  const html = renderToStaticMarkup(React.createElement(card.WeatherCard));
  assert.match(html, /Saved weather/);
  assert.doesNotMatch(html, /Model time|Downloaded|Open-Meteo/);
  assert.match(html, /Conditions unavailable/);
  assert.doesNotMatch(html, /NaN|Humidity 0%|Feels 29/);
  weather = { ...weather, forecastDate: '2026-11-25', rainChance: 90, high: 32, low: 23 };
  const yesterday = renderToStaticMarkup(React.createElement(card.WeatherCard));
  assert.doesNotMatch(yesterday, /90%|H 32/,'a saved previous-day forecast is not labelled as today’s rain/high');
  weather = { ...weather, currentAt: NOW, forecastDate: core.lagosDate(NOW), feelsLike: 31, high: 32, low: 23, humidity: 80, rainChance: 85 };
  const current = renderToStaticMarkup(React.createElement(card.WeatherCard));
  assert.match(current, /Feels like 31°/);
  assert.match(current, /High 32° · Low 23°/);
  assert.doesNotMatch(current, /Model time|Downloaded|Open-Meteo|Humidity/);
});

test('weather age clock pauses in background, refreshes on return and removes its timer/listener', () => {
  let effect, listener, cleanup;
  const values = [];
  const timers = new Set();
  let removed = false;
  const hooks = load('src/features/weather/use-weather-clock.ts', {
    react: { useState: (init) => [init(), (value) => values.push(value)], useEffect: (fn) => { effect = fn; } },
    'react-native': { AppState: { currentState: 'active', addEventListener: (_event, fn) => { listener = fn; return { remove: () => { removed = true; } }; } } },
  }, { setInterval: (fn) => { timers.add(fn); return fn; }, clearInterval: (fn) => timers.delete(fn) });
  assert.ok(hooks.useWeatherClock() > 0);
  cleanup = effect();
  assert.equal(timers.size, 1);
  listener('background');
  assert.equal(timers.size, 0);
  listener('active');
  assert.equal(timers.size, 1);
  assert.equal(values.length, 2);
  cleanup();
  assert.equal(timers.size, 0);
  assert.equal(removed, true);
});

function renderWeatherPage(overrides = {}) {
  const NOW = Date.parse('2026-11-26T13:20:00Z');
  const span = ({ children }) => React.createElement('span', null, children);
  const query = {
    data: core.parseForecast({ current: { time: '2026-11-26T14:15', temperature_2m: 29, weather_code: 2, is_day: 1 } }, null, core.EPE_TOWN, NOW),
    isError: false, isRefetching: false, refetch() {}, ...overrides,
  };
  const page = load('app/weather.tsx', {
    react: React,
    'react-native': { View: span, RefreshControl: () => null, StyleSheet: { create: (s) => s, hairlineWidth: 1 } },
    '../src/components/ui/scroll': { ScrollView: span },
    '@tanstack/react-query': { useQuery: () => query },
    'expo-linear-gradient': { LinearGradient: span },
    '@expo/vector-icons': { Ionicons: () => null },
    'expo-location': {},
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '../src/theme': { colors: {}, radius: {}, spacing: {} },
    '../src/components/ui/text': { AppText: span },
    '../src/components/ui/chip': { Chip: ({ label }) => React.createElement('button', null, label) },
    '../src/components/ui/detail-header': { DetailHeader: ({ title }) => React.createElement('h1', null, title), DETAIL_BAR_HEIGHT: 56 },
    '../src/components/ui/state-views': { EmptyState: ({ title, note }) => React.createElement('div', null, title, note), Skeleton: () => null },
    '../src/features/weather/queries': { describeWeather: core.describeWeather },
    '../src/features/weather/forecast': { ...core, WEATHER_PLACES: [core.EPE_TOWN], fetchForecast() {} },
    '../src/features/weather/core': core,
    '../src/features/weather/use-weather-clock': { useWeatherClock: () => NOW },
    '../src/lib/with-timeout': { withTimeout() {} },
    '../src/lib/haptics': { haptic: { select() {} } },
    '../src/components/ui/route-error': { RouteErrorBoundary: () => null },
  });
  return renderToStaticMarkup(React.createElement(page.default));
}

test('Weather page omits technical location and timestamp copy while retaining forecast and location controls', () => {
  const html = renderWeatherPage();
  assert.doesNotMatch(html, /Location Info|Model estimates|not a local station reading|My location sends|Home always shows|Model time|Downloaded|Open-Meteo/i);
  for (const text of ['Weather', 'My location', 'Epe', '29', 'Hourly forecast', 'Forecast · up to 7 days', 'Humidity', 'Wind']) assert.ok(html.includes(text), text);
});

test('Weather page still explains saved data and refresh failure without technical timestamps', () => {
  const html = renderWeatherPage({ isError: true, data: core.parseForecast({ current: { temperature_2m: 29 } }, null, core.EPE_TOWN, Date.parse('2026-11-25T13:20:00Z')) });
  assert.match(html, /Refresh failed\. Showing the saved forecast/);
  assert.match(html, /saved or undated forecast/);
  assert.doesNotMatch(html, /Model time|Downloaded|Open-Meteo/);
});
