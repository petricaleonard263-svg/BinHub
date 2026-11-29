
const BASE =
    "https://api.github.com/repos/petricaleonard263-svg/BinHub/contents/whitelist.json";

const PRODUCT_ID = 3737423781;
const SHOP_UNIVERSE = 10779606870;
const LICENSE_DURATION = 120;

const json = (data, status = 200) =>
    Response.json(data, {
        status,
        headers: {
            "Cache-Control": "no-store"
        }
    });

const validId = value =>
    /^\d{1,16}$/.test(String(value));

const decode = value =>
    new TextDecoder().decode(
        Uint8Array.from(
            atob(value.replace(/\s/g, "")),
            c => c.charCodeAt(0)
        )
    );

const encode = value =>
    btoa(
        Array.from(
            new TextEncoder().encode(value),
            c => String.fromCharCode(c)
        ).join("")
    );

export default {
    async fetch(req, env) {
        try {
            const url = new URL(req.url);

            const token = String(
                env.GITHUB_TOKEN || ""
            ).trim();

            const apiKey = env.BINHUB_API_KEY;

            // HEALTH CHECK
            if (url.pathname === "/health") {
                return json({
                    ok: true,
                    githubConfigured: Boolean(token),
                    apiKeyConfigured: Boolean(apiKey)
                });
            }

            // OFFICIAL SHOP
            if (
                req.method === "GET" &&
                url.pathname === "/shop"
            ) {
                const response = await fetch(
                    "https://games.roblox.com/v1/games?universeIds=" +
                    SHOP_UNIVERSE
                );

                if (!response.ok) {
                    throw new Error("Shop lookup failed");
                }

                const data = await response.json();
                const game = data.data?.[0];

                if (!game || !game.rootPlaceId) {
                    throw new Error("Shop not found");
                }

                return json({
                    placeId: game.rootPlaceId
                });
            }

            // VALIDATE EXPERIENCE
            if (
                req.method === "GET" &&
                url.pathname === "/validate"
            ) {
                const universe =
                    url.searchParams.get("universe");

                if (!validId(universe)) {
                    return json({
                        error: "invalid universe"
                    }, 400);
                }

                const response = await fetch(
                    "https://games.roblox.com/v1/games?universeIds=" +
                    universe
                );

                if (!response.ok) {
                    throw new Error(
                        "Roblox metadata unavailable"
                    );
                }

                const data = await response.json();
                const game = data.data?.[0];

                return game
                    ? json({ ok: true, name: game.name })
                    : json({ error: "unknown universe" }, 404);
            }

            // GITHUB CONFIGURATION
            if (!token) {
                throw new Error(
                    "GITHUB_TOKEN missing"
                );
            }

            const headers = {
                "Authorization": `Bearer ${token}`,
                "User-Agent": "BinHub",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28"
            };

            // READ WHITELIST
            async function read() {
                const response = await fetch(
                    BASE + "?ref=main",
                    {
                        headers,
                        cache: "no-store"
                    }
                );

                if (!response.ok) {
                    console.error(
                        "GitHub read status:",
                        response.status
                    );

                    throw new Error(
                        "GitHub read " + response.status
                    );
                }

                const file = await response.json();
                const db = JSON.parse(
                    decode(file.content)
                );

                if (
                    !db.licenses ||
                    !db.receipts ||
                    typeof db.licenses !== "object" ||
                    typeof db.receipts !== "object" ||
                    Array.isArray(db.licenses) ||
                    Array.isArray(db.receipts)
                ) {
                    throw new Error(
                        "Invalid whitelist structure"
                    );
                }

                return {
                    sha: file.sha,
                    db
                };
            }

            // LICENSE STATUS
            if (
                req.method === "GET" &&
                url.pathname === "/status"
            ) {
                const universe =
                    url.searchParams.get("universe");

                if (!validId(universe)) {
                    return json({
                        error: "invalid universe"
                    }, 400);
                }

                const { db } = await read();
                const row = db.licenses[universe];
                const expiresAt = row?.expiresAt || 0;

                return json({
                    active: expiresAt > Date.now() / 1000,
                    expiresAt,
                    creatorId: row?.creatorId || 0,
                    creatorType: row?.creatorType || ""
                });
            }

            // PURCHASE ENDPOINT
            if (
                req.method !== "POST" ||
                url.pathname !== "/purchase"
            ) {
                return json({
                    error: "not found"
                }, 404);
            }

            // AUTHORIZATION
            if (
                !apiKey ||
                req.headers.get("X-BinHub-Key") !== apiKey
            ) {
                return json({
                    error: "unauthorized"
                }, 401);
            }

            const purchase = await req.json();

            if (
                purchase.productId !== PRODUCT_ID ||
                !validId(purchase.universeId) ||
                !validId(purchase.buyerId) ||
                typeof purchase.purchaseId !== "string" ||
                !purchase.purchaseId.length ||
                purchase.purchaseId.length > 150
            ) {
                return json({
                    error: "invalid receipt"
                }, 400);
            }

            const key = String(purchase.universeId);

            // GET EXPERIENCE INFORMATION
            const response = await fetch(
                "https://games.roblox.com/v1/games?universeIds=" +
                key
            );

            if (!response.ok) {
                throw new Error(
                    "Roblox metadata unavailable"
                );
            }

            const data = await response.json();
            const game = data.data?.[0];

            if (!game || String(game.id) !== key) {
                return json({
                    error: "invalid experience"
                }, 400);
            }

            // SAVE LICENSE
            for (let attempt = 0; attempt < 5; attempt++) {
                const { sha, db } = await read();

                // PREVENT DUPLICATE RECEIPTS
                if (
                    Object.hasOwn(
                        db.receipts,
                        purchase.purchaseId
                    )
                ) {
                    const old =
                        db.receipts[purchase.purchaseId];

                    if (old.universeId !== key) {
                        return json({
                            error: "receipt target mismatch"
                        }, 409);
                    }

                    return json({
                        ok: true,
                        duplicate: true,
                        expiresAt: old.expiresAt
                    });
                }

                const now = Math.floor(
                    Date.now() / 1000
                );

                const expiresAt =
                    Math.max(
                        now,
                        db.licenses[key]?.expiresAt || 0
                    ) + LICENSE_DURATION;

                db.licenses[key] = {
                    mapName: game.name,
                    universeId: game.id,
                    placeId:
                        purchase.placeId || game.rootPlaceId,
                    rootPlaceId: game.rootPlaceId,
                    creatorId: game.creator.id,
                    creatorType: game.creator.type,
                    creatorUsername: game.creator.name,
                    buyerId: purchase.buyerId,
                    buyerUsername: String(
                        purchase.buyerUsername || ""
                    ).slice(0, 100),
                    accountCreatedApprox:
                        purchase.accountCreatedApprox || null,
                    purchasedAt:
                        new Date(now * 1000).toISOString(),
                    expiresAt,
                    expiresAtISO:
                        new Date(expiresAt * 1000).toISOString()
                };

                db.receipts[purchase.purchaseId] = {
                    universeId: key,
                    expiresAt
                };

                const saved = await fetch(BASE, {
                    method: "PUT",
                    headers: {
                        ...headers,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        message: "Record BinHub license",
                        content: encode(
                            JSON.stringify(db, null, 2) + "\n"
                        ),
                        sha,
                        branch: "main"
                    })
                });

                if (saved.ok) {
                    console.log("License saved successfully");

                    return json({
                        ok: true,
                        expiresAt
                    });
                }

                if (
                    saved.status !== 409 &&
                    saved.status !== 422
                ) {
                    throw new Error(
                        "GitHub write " + saved.status
                    );
                }
            }

            return json({
                error: "retry"
            }, 503);

        } catch (error) {
            console.error(
                "BinHub backend:",
                error.message
            );

            return json({
                error: "temporary backend failure"
            }, 503);
        }
    }
};
