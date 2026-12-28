// @ts-check
import { readdirSync } from 'node:fs';
import js from '@eslint/js';
import angular from 'angular-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import ts from 'typescript-eslint';

/** Every folder in features/, so a new one is covered without a change here. */
const FEATURES = readdirSync(new URL('src/app/features', import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
/** The only features another feature may use. */
const MAY_USE = { task: ['chat', 'changes'], ghost: ['chat'], reviews: ['changes'] };

/** @param {string} regex @param {string} message @returns {import('eslint').Linter.RuleEntry} */
const forbid = (regex, message) => ['error', { patterns: [{ regex, message }] }];
const APP = '^(\\.\\./)+app$';

/** Who may import whom. Imports are relative, so a path out of a folder names the folder it goes to. */
const importRules = [
  {
    files: ['src/app/core/**/*.ts'],
    rules: {
      'no-restricted-imports': forbid(`/features/|${APP}`, 'core must not know about the features that use it.'),
    },
  },
  {
    files: ['src/app/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': forbid(
        `/core/state/|/features/|${APP}`,
        'shared holds no app state: take it as an input, and report back with an output.',
      ),
    },
  },
  ...FEATURES.map((feature) => {
    const others = FEATURES.filter((other) => other !== feature && !MAY_USE[feature]?.includes(other));
    return {
      files: [`src/app/features/${feature}/**/*.ts`],
      rules: {
        'no-restricted-imports': forbid(
          `^(\\.\\./)+(features/)?(${others.join('|')})/|${APP}`,
          'A feature must not import another. Move what both need to core or shared.',
        ),
      },
    };
  }),
];

export default defineConfig(
  globalIgnores(['dist/', '.angular/']),
  {
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, ts.configs.recommendedTypeChecked, angular.configs.tsRecommended],
    // Also lints the templates written inside components, with the *.html rules below.
    processor: angular.processInlineTemplates,
    languageOptions: {
      parserOptions: { project: ['tsconfig.app.json', 'tsconfig.spec.json'], tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'sy', style: 'kebab-case' }],
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'sy', style: 'camelCase' }],
      '@angular-eslint/prefer-host-metadata-property': 'error',
      '@angular-eslint/prefer-service-decorator': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
    },
  },
  ...importRules,
  {
    files: ['e2e/**/*.ts'],
    extends: [js.configs.recommended, ts.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { project: 'e2e/tsconfig.json', tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-restricted-properties': [
        'error',
        { property: 'waitForTimeout', message: 'A fixed wait is too long or too short. Wait for what should happen.' },
      ],
    },
  },
  {
    files: ['src/**/*.html'],
    ignores: ['src/index.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
  },
);
