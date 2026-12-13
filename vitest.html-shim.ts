// Stand-in for OMP's `import template from "./*.html" with { type: "text" }`
// pages. OAuth callback pages are not exercised by these tests, and Vite's
// import analysis rejects the raw HTML before a plugin can rewrite it.
export default "";
