const crypto = require('crypto');

const PREFIX = 'sift:bearer:';
const TTL_SECS = 30 * 24 * 60 * 60; // 30 days

function bearerKey(token) {
    return PREFIX + token;
}

function createBearerAuth({ redis, pool }) {
    async function issueToken(userId) {
        const token = crypto.randomBytes(32).toString('hex');
        await redis.set(bearerKey(token), String(userId), { EX: TTL_SECS });
        return token;
    }

    async function revokeToken(token) {
        if (!token) return;
        await redis.del(bearerKey(token));
    }

    function tokenFromReq(req) {
        const h = String(req.headers.authorization || '');
        const m = /^Bearer\s+(\S+)$/i.exec(h);
        return m ? m[1] : '';
    }

    async function middleware(req, _res, next) {
        if (req.user) return next();
        const token = tokenFromReq(req);
        if (!token) return next();
        try {
            const userId = await redis.get(bearerKey(token));
            if (!userId) return next();
            const found = await pool.query('SELECT * FROM users WHERE id = $1', [userId]);
            const user = found.rows[0];
            if (!user) {
                await revokeToken(token);
                return next();
            }
            req.user = user;
            req.bearerToken = token;
            // Refresh TTL on use.
            await redis.expire(bearerKey(token), TTL_SECS);
        } catch (err) {
            console.error('bearer auth:', err);
        }
        next();
    }

    return { issueToken, revokeToken, tokenFromReq, middleware };
}

module.exports = { createBearerAuth, TTL_SECS };
