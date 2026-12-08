import {jsx} from "@b9g/crank/standalone";
import {renderer} from "@b9g/crank/html";
import {Router} from "@b9g/router";
import {trailingSlash} from "@b9g/router/middleware";
import {assets as assetsMiddleware} from "@b9g/assets/middleware";

import {collectDocuments} from "./models/document.js";

import HomeView from "./views/home.js";
import GuideView from "./views/guide.js";
import {BlogIndexView, BlogPostView, collectPosts} from "./views/blog.js";
import {
	ReferenceView,
	referenceURLs,
	TerminalsView,
	TerminalView,
	WebView,
} from "./views/reference.js";
import ExamplesView from "./views/examples.js";
import NotFoundView from "./views/not-found.js";

// Asset imports. Shovel bundles each one and hands back a content-hashed URL,
// so nothing here is a hardcoded path.
import clientCSS from "./styles/client.css" with {assetBase: "/static/"};
// The player's stylesheet ships as a real <link>: a dynamic import() of a
// .css file bundles to a no-op module, which left the player unstyled --
// giant raw SVG controls and a collapsed terminal box.
import navbarScript from "./clients/navbar.ts" with {assetBase: "/static/"};
import searchScript from "./clients/search.ts" with {assetBase: "/static/"};
import examplesScript from "./clients/examples.ts" with {assetBase: "/static/"};
// What the sandbox iframe's import map resolves bare specifiers to:
// "@b9g/termdom" is the engine, "node:fs" and "node:path" are the in-memory
// filesystem. Programs on the examples page import them as written.
import sandboxTermdomScript from "./clients/sandbox-termdom.ts" with {assetBase: "/static/"};
import sandboxWorkerScript from "./clients/sandbox-worker.ts" with {assetBase: "/static/"};
import virtualFSScript from "./models/virtual-fs.ts" with {assetBase: "/static/"};
// The terminal emulator's own stylesheet, linked from the examples page alone.
import xtermCSS from "@xterm/xterm/css/xterm.css" with {assetBase: "/static/"};
import favicon from "../static/favicon.ico" with {assetBase: "/", assetName: "favicon.ico"};
import logo from "../static/logo.svg" with {assetBase: "/static/", assetName: "[name].[ext]"};

// A recorded terminal session, rendered to GIF so it plays in any browser
// with no client JavaScript. Solitaire is the one program the site shows
// this way: every other figure is the program itself, running in the page.
import solitaireGif from "../static/casts/solitaire.gif" with {assetBase: "/static/", assetName: "[name].[ext]"};

export const assets = {
	clientCSS,
	navbarScript,
	searchScript,
	examplesScript,
	sandboxTermdomScript,
	sandboxWorkerScript,
	virtualFSScript,
	xtermCSS,
	favicon,
	logo,
};

export const castGifs: Record<string, string> = {
	solitaire: solitaireGif,
};

const SITE = "https://termdom.org";

const router = new Router();

router.use(trailingSlash("append"));
router.use(assetsMiddleware());

/**
 * Render a view to a response. Every URL carries its trailing slash, because
 * GitHub Pages serves `path/index.html` for `path/` and a link written
 * without the slash costs a redirect.
 */
async function renderView(
	View: any,
	url: string,
	params: Record<string, string> = {},
): Promise<Response> {
	if (!url.endsWith("/")) {
		url = url + "/";
	}

	const html = await renderer.render(jsx`
		<${View} url=${url} params=${params} />
	`);

	return new Response(html, {headers: {"Content-Type": "text/html"}});
}

router
	.route("/")
	.get(async (request) => renderView(HomeView, new URL(request.url).pathname));

router
	.route("/guides/:slug/")
	.get(async (request, context) =>
		renderView(GuideView, new URL(request.url).pathname, context.params),
	);

router
	.route("/blog/")
	.get(async (request) =>
		renderView(BlogIndexView, new URL(request.url).pathname),
	);

router
	.route("/blog/:slug/")
	.get(async (request, context) =>
		renderView(BlogPostView, new URL(request.url).pathname, context.params),
	);

router
	.route("/examples/")
	.get(async (request) =>
		renderView(ExamplesView, new URL(request.url).pathname),
	);

router
	.route("/reference/")
	.get(async (request) =>
		renderView(ReferenceView, new URL(request.url).pathname),
	);

router
	.route("/reference/web/")
	.get(async (request) => renderView(WebView, new URL(request.url).pathname));

router
	.route("/reference/terminals/")
	.get(async (request) =>
		renderView(TerminalsView, new URL(request.url).pathname),
	);

// The web half of the reference was a page of its own, and links to it
// are out there.
router.route("/compatibility/").get(async () =>
	new Response(movedPage("/reference/web/", "Web platform support"), {
		headers: {"Content-Type": "text/html"},
	}),
);

router
	.route("/reference/terminals/:slug/")
	.get(async (request, context) =>
		renderView(TerminalView, new URL(request.url).pathname, context.params),
	);

router.route("/pagefind/:path*").get(async (request) => {
	const url = new URL(request.url);
	const path = url.pathname.replace("/pagefind/", "");
	try {
		const pagefindDir = await self.directories.open("pagefind");
		const parts = path.split("/");
		let dir = pagefindDir;
		for (let i = 0; i < parts.length - 1; i++) {
			dir = await dir.getDirectoryHandle(parts[i]);
		}
		const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
		const file = await fileHandle.getFile();
		return new Response(await file.arrayBuffer(), {
			headers: {"Content-Type": contentTypeFor(path)},
		});
	} catch {
		return new Response("Not found", {status: 404});
	}
});

const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;

router.route("/robots.txt").get(async () => {
	return new Response(robotsTxt, {headers: {"Content-Type": "text/plain"}});
});

router.route("/sitemap.xml").get(async () => {
	return new Response(await generateSitemap(), {
		headers: {"Content-Type": "application/xml"},
	});
});

// The catch-all has to be registered last, or it swallows everything above it.
router.route("*").all(async (request) => {
	const response = await renderView(
		NotFoundView,
		new URL(request.url).pathname,
	);
	return new Response(await response.text(), {
		status: 404,
		headers: {"Content-Type": "text/html"},
	});
});

self.addEventListener("fetch", (event: any) => {
	event.respondWith(router.handle(event.request));
});

self.addEventListener("install", (event: any) => {
	event.waitUntil(generateStaticSite());
});

/** A page that sends its reader on to where it moved. */
function movedPage(to: string, title: string): string {
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${SITE}${to}"><title>${title}</title></head><body data-pagefind-ignore><a href="${to}">Moved to ${to}</a></body></html>`;
}

function contentTypeFor(path: string): string {
	if (path.endsWith(".js")) return "text/javascript";
	if (path.endsWith(".json")) return "application/json";
	if (path.endsWith(".css")) return "text/css";
	if (path.endsWith(".wasm")) return "application/wasm";
	return "application/octet-stream";
}

async function guideURLs(): Promise<string[]> {
	const docsDir = await self.directories.open("docs");
	const guidesDir = await docsDir.getDirectoryHandle("guides");
	const docs = await collectDocuments(guidesDir, "guides");
	return docs.filter((doc) => doc.attributes.publish).map((doc) => doc.url);
}

async function blogURLs(): Promise<string[]> {
	return (await collectPosts()).map((doc) => doc.url);
}

async function allRoutes(): Promise<string[]> {
	return [
		"/",
		"/examples/",
		"/blog/",
		...referenceURLs(),
		...(await guideURLs()),
		...(await blogURLs()),
	];
}

async function generateSitemap(): Promise<string> {
	const routes = await allRoutes();
	const urls = routes
		.map((route) => `\t<url>\n\t\t<loc>${SITE}${route}</loc>\n\t</url>`)
		.join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/**
 * Static generation: the worker fetches its own routes and writes the
 * responses out as files. One code path serves development and produces the
 * build, so the deployed site is the site you were just looking at.
 */
async function generateStaticSite(): Promise<void> {
	if (import.meta.env.MODE !== "production") {
		return;
	}

	const publicDir = await self.directories.open("public");

	const write = async (filePath: string, content: string): Promise<void> => {
		const parts = filePath.split("/");
		let dir = publicDir;
		for (let i = 0; i < parts.length - 1; i++) {
			dir = await dir.getDirectoryHandle(parts[i], {create: true});
		}
		const fileHandle = await dir.getFileHandle(parts[parts.length - 1], {
			create: true,
		});
		const writable = await fileHandle.createWritable();
		await writable.write(content);
		await writable.close();
	};

	for (const route of await allRoutes()) {
		const response = await fetch(route);
		if (!response.ok) {
			throw new Error(
				`Could not render ${route}: the server answered ${response.status}.`,
			);
		}
		const filePath =
			route === "/" ? "index.html" : `${route.slice(1)}index.html`;
		await write(filePath, await response.text());
	}

	// The examples page was the playground once, and links to it are out there.
	await write("playground/index.html", movedPage("/examples/", "Examples"));
	await write(
		"compatibility/index.html",
		movedPage("/reference/web/", "Web platform support"),
	);

	// GitHub Pages serves 404.html for anything it cannot find.
	await write("404.html", await renderer.render(jsx`<${NotFoundView} />`));

	await write("robots.txt", robotsTxt);
	await write("sitemap.xml", await generateSitemap());
}
