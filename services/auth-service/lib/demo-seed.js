const { hashPassword, verifyPassword } = require('./auth/password');

const DEMO_USERNAME = 'demo';
const DEMO_PASSWORD = 'demodemo';
const DEMO_MAILBOX = 'demo@example.com';
const GREEN = 0x2ecc71;
const BLUE = 0x3498db;

function isDemoUsername(username) {
    return String(username || '').trim().toLowerCase() === DEMO_USERNAME;
}

function isDemoUser(user) {
    return Boolean(user && isDemoUsername(user.username));
}

async function ensureDemoUser(pool) {
    const existing = await pool.query(
        `SELECT id, username FROM users WHERE lower(username) = lower($1)`,
        [DEMO_USERNAME]
    );
    let userId = existing.rows[0]?.id;
    if (!userId) {
        const passwordHash = await hashPassword(DEMO_PASSWORD);
        const created = await pool.query(
            `INSERT INTO users (username, password_hash, timezone, digest_local_time)
             VALUES ($1, $2, 'America/Los_Angeles', '09:00'::time)
             RETURNING id`,
            [DEMO_USERNAME, passwordHash]
        );
        userId = created.rows[0].id;
        console.log('demo seed: created user demo');
    } else {
        const row = await pool.query(
            `SELECT password_hash FROM users WHERE id = $1`,
            [userId]
        );
        const ok = await verifyPassword(DEMO_PASSWORD, row.rows[0]?.password_hash);
        if (!ok) {
            const passwordHash = await hashPassword(DEMO_PASSWORD);
            await pool.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
                passwordHash,
                userId
            ]);
            console.log('demo seed: restored demo password');
        }
        await pool.query(
            `UPDATE users
             SET timezone = 'America/Los_Angeles',
                 digest_local_time = '09:00'::time
             WHERE id = $1`,
            [userId]
        );
    }

    await seedRulesIfEmpty(pool, userId);
    await seedDigestsIfEmpty(pool, userId);
    return userId;
}

async function seedRulesIfEmpty(pool, userId) {
    const count = await pool.query(
        `SELECT COUNT(*)::int AS n FROM user_mail_rules WHERE user_id = $1`,
        [userId]
    );
    if ((count.rows[0]?.n || 0) > 0) return;

    const rules = [
        {
            type: 'mute',
            pattern: 'newsletters',
            instruction: 'Skip / ignore newsletters and marketing blasts',
            color: null
        },
        {
            type: 'instruction',
            pattern: 'financial transactions',
            instruction: 'Keep emails about real personal financial transactions',
            color: GREEN
        },
        {
            type: 'job_filter',
            pattern: 'early career software engineer',
            instruction: null,
            color: BLUE
        }
    ];
    for (const r of rules) {
        await pool.query(
            `INSERT INTO user_mail_rules (user_id, rule_type, pattern, instruction, color)
             VALUES ($1, $2, $3, $4, $5)`,
            [userId, r.type, r.pattern, r.instruction, r.color]
        );
    }
    console.log('demo seed: rules');
}

async function seedDigestsIfEmpty(pool, userId) {
    const count = await pool.query(
        `SELECT COUNT(*)::int AS n FROM digests WHERE user_id = $1`,
        [userId]
    );
    if ((count.rows[0]?.n || 0) > 0) return;

    const digests = [
        {
            daysAgo: 1,
            kind: 'scheduled',
            summary:
                'Good morning.\n\n• PayPal: August statement is ready\n• Empower: daily financial monitor\n• Recruiter follow-up on next steps',
            kept: [
                {
                    from: 'PayPal <noreply@service.paypal.com>',
                    subject: 'Your August account statement is available',
                    fact: 'August account statement available',
                    outcome: 'keep via qwen: financial transactions'
                },
                {
                    from: 'Empower <no-reply@email.empower.com>',
                    subject: 'Your daily financial monitor',
                    fact: 'Daily financial monitor update',
                    outcome: 'keep via qwen: personal finance update'
                },
                {
                    from: 'Alex Rivera <alex@example.com>',
                    subject: 'Next steps',
                    fact: 'Team requests next steps after meeting',
                    outcome: 'keep via qwen: meeting confirmation'
                }
            ],
            skipped: [
                {
                    from: 'TLDR AI <dan@tldrnewsletter.com>',
                    subject: 'Agents, sponsored chats, harness tax',
                    outcome: 'skip via qwen: newsletter blast'
                },
                {
                    from: 'Grubhub <email@a.grubhub.com>',
                    subject: 'Last call for 30% off',
                    outcome: 'skip via qwen: newsletter blast'
                }
            ]
        },
        {
            daysAgo: 2,
            kind: 'scheduled',
            summary:
                'Good morning.\n\n• Donation confirmation ($5 to ACS)\n• Interview loop update from Greenhouse',
            kept: [
                {
                    from: 'Tremendous <rewards@reward.tremendous.com>',
                    subject: 'Thank you for your $5.00 USD donation',
                    fact: 'You donated $5.00 USD to American Cancer Society',
                    outcome: 'keep via qwen: payment confirmation'
                },
                {
                    from: 'Greenhouse <noreply@greenhouse.io>',
                    subject: 'Your application status',
                    fact: 'Application moved to interview stage',
                    outcome: 'keep via qwen: application update'
                }
            ],
            skipped: [
                {
                    from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>',
                    subject: 'Artificial Intelligence Engineer roles for you',
                    outcome: 'skip via qwen: job-site product ad'
                },
                {
                    from: 'Amazon.com <store-news@amazon.com>',
                    subject: 'Prime members are about to save BIG',
                    outcome: 'skip via qwen: product ad not a specific opening'
                },
                {
                    from: 'Olive Garden <OliveGarden@e.olivegarden.com>',
                    subject: '120 ways to pasta',
                    outcome: 'skip via qwen: newsletter blast'
                }
            ]
        },
        {
            daysAgo: 4,
            kind: 'replay',
            summary:
                'Good afternoon.\n\n• Calendar hold confirmed for Friday\n• Bank charge alert matched your finance rule',
            kept: [
                {
                    from: 'Calendar <calendar-notification@google.com>',
                    subject: 'Accepted: Friday sync',
                    fact: 'Friday sync accepted',
                    outcome: 'keep via qwen: meeting confirmation'
                },
                {
                    from: 'Schwab <alerts@schwab.com>',
                    subject: 'Account activity',
                    fact: 'Payment received for $120.00',
                    outcome: 'keep via qwen: financial transactions'
                }
            ],
            skipped: [
                {
                    from: 'Best Western Rewards <deals@email.bestwesternrewards.com>',
                    subject: 'Your Fall Escape Is Waiting',
                    outcome: 'skip via qwen: newsletter blast'
                }
            ]
        }
    ];

    let msgSeq = 0;
    for (const d of digests) {
        const end = new Date();
        end.setUTCDate(end.getUTCDate() - d.daysAgo);
        end.setUTCHours(16, 0, 0, 0);
        const start = new Date(end);
        start.setUTCDate(start.getUTCDate() - 1);

        const inserted = await pool.query(
            `INSERT INTO digests (user_id, window_start, window_end, kind, status, summary, created_at)
             VALUES ($1, $2, $3, $4, 'completed', $5, $3)
             RETURNING id`,
            [userId, start.toISOString(), end.toISOString(), d.kind, d.summary]
        );
        const digestId = inserted.rows[0].id;

        for (const m of d.kept) {
            msgSeq += 1;
            await insertMessage(pool, {
                userId,
                digestId,
                seq: msgSeq,
                when: end,
                kind: 'notice',
                ...m
            });
        }
        for (const m of d.skipped) {
            msgSeq += 1;
            await insertMessage(pool, {
                userId,
                digestId,
                seq: msgSeq,
                when: end,
                kind: 'promo',
                fact: null,
                ...m
            });
        }
    }
    console.log('demo seed: digests + messages');
}

async function insertMessage(pool, { userId, digestId, seq, when, kind, from, subject, fact, outcome }) {
    const gmailId = `demo-msg-${seq}`;
    await pool.query(
        `INSERT INTO ingested_messages (
            user_id, mailbox, gmail_message_id, from_address, subject, snippet, body_text,
            internal_date, ingested_at, digest_id, kind, outcome,
            fact_who, fact_what, fact_when, fact_summary
         ) VALUES (
            $1, $2, $3, $4, $5, $6, $6,
            $7, $7, $8, $9, $10,
            NULL, NULL, NULL, $11
         )`,
        [
            userId,
            DEMO_MAILBOX,
            gmailId,
            from,
            subject,
            fact || subject,
            when.toISOString(),
            digestId,
            kind,
            outcome,
            fact
        ]
    );
}

module.exports = {
    DEMO_USERNAME,
    DEMO_PASSWORD,
    DEMO_MAILBOX,
    isDemoUsername,
    isDemoUser,
    ensureDemoUser
};
