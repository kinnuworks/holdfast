// Lint for the glasses app and the server: the recommended JavaScript and TypeScript rules.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'server/models/**', 'evidence/**', 'field/**', 'judging/**', '.kit/**', 'scripts/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['app/src/**/*.ts', 'server/src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    // Dropping a field with a rest sibling ({ firedAt: _f, ...rest }) is how we omit fields on purpose.
    rules: { '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true, varsIgnorePattern: '^_', argsIgnorePattern: '^_' }] },
  },
)
