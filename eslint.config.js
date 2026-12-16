import tseslint from 'typescript-eslint';

// fixtures/ is sample input to analyze, not project code.
export default tseslint.config(
  { ignores: ['dist', 'fixtures', 'depdiff-obs'] },
  tseslint.configs.recommended,
);
