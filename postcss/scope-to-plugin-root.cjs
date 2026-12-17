// postcss/scope-to-plugin-root.cjs — replaces v3's `important: '.my-dnd-vault'`
const ROOT = '.my-dnd-vault';

/**
 * A `@keyframes` stop (`from`, `to`, `0%`) is a rule to PostCSS but not a
 * selector. Prefixed, it reads `.my-dnd-vault from`, which no browser accepts,
 * and the minifier then drops every stop: until MYDND-373 all thirteen
 * `@keyframes` shipped as `{}` and nothing animated. Keyframe names are
 * document-wide whatever we do, which is why ours carry `mydnd-` / `vs-`.
 */
const inKeyframes = rule =>
  rule.parent?.type === 'atrule' && /(?:^|-)keyframes$/i.test(rule.parent.name);

module.exports = {
  postcssPlugin: 'scope-to-plugin-root',
  OnceExit(root) {
    root.walkRules(rule => {
      if (inKeyframes(rule)) return;
      rule.selectors = [...new Set(rule.selectors.map(sel => {
        if (sel === ':root' || sel === ':host') return ROOT;
        return sel.startsWith(ROOT) ? sel : `${ROOT} ${sel}`;
      }))];
    });
  },
};
