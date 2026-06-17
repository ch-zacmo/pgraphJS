module.exports = [
    {
        ignores: [
            'dist/**',
            'node_modules/**',
        ],
    },
    {
        files: [
            '**/*.js',
            '**/*.cjs',
        ],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                CustomEvent: 'readonly',
                HTMLElement: 'readonly',
                __dirname: 'readonly',
                console: 'readonly',
                document: 'readonly',
                globalThis: 'readonly',
                process: 'readonly',
                window: 'readonly',
            },
        },
        rules: {
            curly: ['error', 'all'],
            eqeqeq: ['error', 'always'],
            'no-undef': 'error',
            'no-unused-vars': ['error', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            }],
        },
    },
];
