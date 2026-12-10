import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Labels the one-file demo build so nobody mistakes it for the real site.
const demoLabel = (): Plugin => ({
  name: 'demo-label',
  transformIndexHtml: (html) =>
    html.replace(
      /<title>.*?<\/title>/,
      `<title>Saura &amp; Sabrina (demo preview)</title>
    <meta name="claude:search" content="Demo preview of a private memory site for a couple, filled with sample content. Spin a globe of visited places, browse trips and celebrations with photo galleries, read first-message chat chapters, and play a year in review as story cards or a short film. Warm blush paper, serif type and amber film date stamps. Also called a travel journal, relationship scrapbook or year wrapped." />`,
    ),
})

// `npm run build` makes the normal site in dist/.
// `npm run build:preview` makes one self-contained demo file in dist-preview/.
export default defineConfig(({ mode }) => ({
  // Relative addresses, so the built site works at a domain's root (Vercel, Netlify) and in a
  // sub-folder (GitHub Pages serves it at /<repository>/).
  base: './',
  plugins: [react(), ...(mode === 'singlefile' ? [viteSingleFile(), demoLabel()] : [])],
  build: mode === 'singlefile' ? { outDir: 'dist-preview' } : {},
}))
