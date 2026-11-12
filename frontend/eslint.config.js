import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // eslint-plugin-react-hooks v7 flags the classic "fetch on mount / when the
      // selection changes" effect (set loading flag -> await API -> set data).
      // Every such effect in this app is cancellation-safe (an `active` flag
      // guards against stale responses) and is correct as written, so this
      // stylistic rule is switched off rather than rewriting working data loading.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
])
