-- Add stock tracking to market_items and seed default market catalog

ALTER TABLE market_items ADD COLUMN IF NOT EXISTS stock_available INT NOT NULL DEFAULT 100;

INSERT INTO market_items (
    name,
    description,
    type,
    price,
    stat_bonus_hack,
    stat_bonus_stealth,
    stat_bonus_combat,
    stock_available
)
SELECT
    v.name,
    v.description,
    v.type,
    v.price,
    v.stat_bonus_hack,
    v.stat_bonus_stealth,
    v.stat_bonus_combat,
    v.stock_available
FROM (
    VALUES
        ('Quantum Decryptor Node', 'High-frequency decryption module (+15 Hacking Power).', 'GADGET', 1200, 15, 0, 0, 50),
        ('Aegis Shield Bypass Key', 'Single-use override key for corporate perimeter ICE (+10 Stealth).', 'CYBERWARE', 850, 5, 10, 0, 30),
        ('Encrypted Corporate Data Chip', 'Black-market data ledger containing high-value corporate intel.', 'CONSUMABLE', 450, 0, 0, 0, 100),
        ('Neural Interface Overclock', 'Stimulant upgrade pushing agent response times to the limit (+20 Hacking Power).', 'CYBERWARE', 2500, 20, 5, 0, 15)
) AS v (
    name,
    description,
    type,
    price,
    stat_bonus_hack,
    stat_bonus_stealth,
    stat_bonus_combat,
    stock_available
)
WHERE NOT EXISTS (
    SELECT 1
    FROM market_items m
    WHERE m.name = v.name
);
