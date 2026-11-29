import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chaveAGB, treeCO2e, woodDensity, estimateCO2e, creditsFromKg,
  IPCC_CARBON_FRACTION, CO2_C_RATIO, IPCC_ROOT_SHOOT, DEFAULT_WOOD_DENSITY,
  METHODOLOGIES, publicMethodologies,
} from './methodology.mjs';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

test('wood density: known species resolve, unknown falls back to the pantropical default', () => {
  assert.equal(woodDensity('gmelina'), 0.42);
  assert.equal(woodDensity('GMELINA'), 0.42, 'case-insensitive');
  assert.equal(woodDensity('unknownium'), DEFAULT_WOOD_DENSITY);
  assert.equal(woodDensity(null), DEFAULT_WOOD_DENSITY);
});

test('Chave 2014 Eq.7 matches the closed form, and bad inputs yield zero (never credits)', () => {
  // 0.0673 × (ρ·D²·H)^0.976
  const expected = 0.0673 * Math.pow(0.42 * 8 ** 2 * 5, 0.976);
  near(chaveAGB(0.42, 8, 5), expected);
  near(chaveAGB(0.42, 8, 5), 8.0414, 1e-3);
  for (const bad of [[0, 8, 5], [0.42, 0, 5], [0.42, 8, 0], [-0.4, 8, 5], [0.42, -1, 5]]) {
    assert.equal(chaveAGB(...bad), 0, `inputs ${bad}`);
  }
});

test('treeCO2e composes AGB → root:shoot → carbon fraction → CO₂ ratio', () => {
  const agb = chaveAGB(0.42, 8, 5);
  const r = IPCC_ROOT_SHOOT.tropical_moist_broadleaf;
  const expected = (agb + agb * r) * IPCC_CARBON_FRACTION * CO2_C_RATIO;
  near(treeCO2e({ species: 'gmelina', dbh: 8, height: 5 }), expected);
  near(treeCO2e({ species: 'gmelina', dbh: 8, height: 5 }), 18.9855, 1e-3);
  // a dry-broadleaf forest has a larger root:shoot, so more CO₂e for the same stem
  assert.ok(treeCO2e({ species: 'gmelina', dbh: 8, height: 5 }, 'tropical_dry_broadleaf')
    > treeCO2e({ species: 'gmelina', dbh: 8, height: 5 }, 'tropical_moist_broadleaf'));
  assert.equal(treeCO2e({ species: 'gmelina', dbh: 0, height: 5 }), 0);
});

test('estimateCO2e (allometric): mean net of the live sample, scaled, with a conservativeness haircut', () => {
  const method = METHODOLOGIES['DEMO-AGROFORESTRY-2'];
  const trees = Array.from({ length: 40 }, (_, i) => ({ species: 'gmelina', dbh: 8, height: 5, alive: i < 34 }));
  const est = estimateCO2e(method, { estAlive: 340, survival: { trees } });

  assert.equal(est.model, 'allometric');
  assert.equal(est.liveSample, 34, 'dead sample trees are excluded');
  near(est.grossMeanKgPerTree, 18.9855, 1e-3);
  near(est.baselineKgPerTree, 1.5416, 1e-3);           // default ρ, dbh 3, height 2
  near(est.netMeanKgPerTree, est.grossMeanKgPerTree - est.baselineKgPerTree, 1e-9);
  // net mean × estAlive × (1 − 0.15)
  near(est.kgCO2e, est.netMeanKgPerTree * 340 * 0.85, 1e-6);
  assert.equal(creditsFromKg(est.kgCO2e), 5);
});

test('estimateCO2e (allometric): never negative; no live measurements means no credits', () => {
  const method = METHODOLOGIES['DEMO-AGROFORESTRY-2'];
  // tiny trees below the baseline counterfactual → net clamped to 0
  const tiny = [{ species: 'default', dbh: 1, height: 1, alive: true }];
  assert.equal(estimateCO2e(method, { estAlive: 100, survival: { trees: tiny } }).kgCO2e, 0);
  // all dead
  const dead = [{ species: 'gmelina', dbh: 8, height: 5, alive: false }];
  assert.equal(estimateCO2e(method, { estAlive: 0, survival: { trees: dead } }).kgCO2e, 0);
  // missing measurements entirely
  assert.equal(estimateCO2e(method, { estAlive: 340, survival: {} }).kgCO2e, 0);
});

test('estimateCO2e (fixed): v0/v1 keep the flat tree-year factor', () => {
  const v1 = estimateCO2e(METHODOLOGIES['DEMO-AGROFORESTRY-1'], { estAlive: 340 });
  assert.equal(v1.model, 'fixed');
  assert.equal(v1.kgCO2e, 340 * 18);
  assert.equal(creditsFromKg(v1.kgCO2e), 6);
  assert.equal(estimateCO2e(METHODOLOGIES['DEMO-AGROFORESTRY-0'], { estAlive: 100 }).kgCO2e, 100 * 20);
});

test('publicMethodologies exposes the biomass model so a UI can tell fixed from allometric', () => {
  const pub = publicMethodologies();
  const byId = Object.fromEntries(pub.map((m) => [m.id, m]));
  assert.equal(byId['DEMO-AGROFORESTRY-1'].biomassModel, 'fixed');
  assert.equal(byId['DEMO-AGROFORESTRY-2'].biomassModel, 'allometric');
  assert.equal(byId['DEMO-AGROFORESTRY-2'].kgCO2ePerTreeYear, null);
});
