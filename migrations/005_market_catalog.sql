-- Reconcile market_items catalog without modifying stock on existing rows or deleting rows

UPDATE market_items AS m
SET
    description = v.description,
    type = v.type,
    price = v.price,
    stat_bonus_hack = v.stat_bonus_hack,
    stat_bonus_stealth = v.stat_bonus_stealth,
    stat_bonus_combat = v.stat_bonus_combat
FROM (
    VALUES
        ('Quantum Decryptor Node', 'Boosts hacking throughput on encrypted targets.', 'CYBERWARE', 1200, 8, 0, 0),
        ('Aegis Shield Bypass Key', 'Utility tool for slipping past corp firewalls.', 'GADGET', 2500, 0, 6, 0),
        ('Encrypted Corporate Data Chip', 'Tradeable raw data, no combat use.', 'CONSUMABLE', 800, 0, 0, 0),
        ('Neural Combat Rig', 'Cyberware implant for close-quarters enforcement.', 'CYBERWARE', 1800, 0, 0, 10),
        ('Neural Interface Overclock', 'Stimulant upgrade pushing agent response times to the limit (+20 Hacking Power).', 'CYBERWARE', 2500, 20, 5, 0)
) AS v (
    name,
    description,
    type,
    price,
    stat_bonus_hack,
    stat_bonus_stealth,
    stat_bonus_combat
)
WHERE m.name = v.name;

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
    100
FROM (
    VALUES
        ('Quantum Decryptor Node', 'Boosts hacking throughput on encrypted targets.', 'CYBERWARE', 1200, 8, 0, 0),
        ('Aegis Shield Bypass Key', 'Utility tool for slipping past corp firewalls.', 'GADGET', 2500, 0, 6, 0),
        ('Encrypted Corporate Data Chip', 'Tradeable raw data, no combat use.', 'CONSUMABLE', 800, 0, 0, 0),
        ('Neural Combat Rig', 'Cyberware implant for close-quarters enforcement.', 'CYBERWARE', 1800, 0, 0, 10),
        ('Neural Interface Overclock', 'Stimulant upgrade pushing agent response times to the limit (+20 Hacking Power).', 'CYBERWARE', 2500, 20, 5, 0)
) AS v (
    name,
    description,
    type,
    price,
    stat_bonus_hack,
    stat_bonus_stealth,
    stat_bonus_combat
)
WHERE NOT EXISTS (
    SELECT 1
    FROM market_items m
    WHERE m.name = v.name
);
