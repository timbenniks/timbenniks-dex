import { defineConfig } from "vitepress";

const nav = [
  { text: "Guide", link: "/guide/what-is-dex", activeMatch: "/guide/" },
  { text: "Concepts", link: "/concepts/how-it-works", activeMatch: "/concepts/" },
  { text: "TUI", link: "/product/tui", activeMatch: "/product/" },
  { text: "Reference", link: "/reference/cli", activeMatch: "/reference/" },
];

const sidebar = [
  {
    text: "Introduction",
    items: [
      { text: "What is Dex?", link: "/guide/what-is-dex" },
      { text: "Prerequisites", link: "/guide/prerequisites" },
      { text: "Installation", link: "/guide/installation" },
      { text: "Getting started", link: "/guide/getting-started" },
      { text: "First live project", link: "/guide/live-project" },
    ],
  },
  {
    text: "Concepts",
    items: [
      { text: "How it works", link: "/concepts/how-it-works" },
      { text: "State and evidence", link: "/concepts/state" },
      { text: "Permissions and gates", link: "/concepts/permissions" },
    ],
  },
  {
    text: "Product",
    items: [
      { text: "TUI cockpit", link: "/product/tui" },
      { text: "Agents and runtimes", link: "/product/agents" },
    ],
  },
  {
    text: "Reference",
    items: [
      { text: "CLI", link: "/reference/cli" },
      { text: "Configuration", link: "/reference/configuration" },
      { text: "Environment", link: "/reference/environment" },
      { text: "Errors", link: "/reference/errors" },
    ],
  },
  {
    text: "More",
    items: [
      { text: "Troubleshooting", link: "/guide/troubleshooting" },
      { text: "Contributing", link: "/contribute" },
    ],
  },
];

export default defineConfig({
  title: "Dex",
  description: "Local-first AI engineering orchestration for the terminal.",
  lang: "en-US",
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: "localhostLinks",
  markdown: {
    theme: {
      light: "github-light",
      dark: "github-dark",
    },
  },
  themeConfig: {
    siteTitle: "Dex",
    logo: "/logo.svg",
    search: { provider: "local" },
    outline: { level: [2, 3], label: "On this page" },
    nav,
    sidebar,
    socialLinks: [{ icon: "github", link: "https://github.com/timbenniks/timbenniks-dex" }],
    editLink: {
      pattern: "https://github.com/timbenniks/timbenniks-dex/edit/main/website/:path",
      text: "Edit this page on GitHub",
    },
    footer: {
      message: "Agents execute. Dex coordinates.",
      copyright: "MIT · local-first",
    },
  },
  head: [
    ["link", { rel: "icon", href: "/logo.svg", type: "image/svg+xml" }],
    ["meta", { name: "theme-color", content: "#10141a" }],
  ],
});
