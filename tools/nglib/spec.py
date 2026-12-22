"""Expected sizes (frame w, frame h, frame count) of every generated asset. The validator enforces this."""

SPRITES = {
    # heroes
    "knight_idle": (16, 16, 4), "knight_run": (16, 16, 6), "knight_parry": (16, 16, 3),
    "knight_dash": (16, 16, 2), "knight_death": (16, 16, 6),
    "wisp_idle": (16, 16, 4), "wisp_pulse": (16, 16, 3), "wisp_dash": (16, 16, 2), "wisp_death": (16, 16, 6),
    "hero_shadow": (12, 6, 1),
    # threats
    "orb_small": (6, 6, 2), "orb_large": (10, 10, 2), "rune_shard": (8, 8, 2),
    "blade": (16, 16, 4), "wraith": (16, 16, 4), "wraith_fade": (16, 16, 4),
    "orb_armored": (10, 10, 2), "orb_armored_crack": (10, 10, 2), "orb_split": (8, 8, 2), "blood_sigil": (32, 32, 4),
    # the hunts (FEATURES.knot, FEATURES.briar; dark until enabled)
    "hex_knot": (12, 12, 4), "briar_tile": (8, 8, 2), "briar_post": (8, 12, 1), "edge_gap": (5, 5, 1),
    # effects
    "parry_pulse": (24, 24, 4), "parry_spark": (4, 4, 8), "dash_trail": (16, 16, 3),
    "knight_bash": (32, 32, 4), "knight_cloak_trail": (16, 16, 3), "dust_puff": (8, 8, 4),
    "hit_flash": (16, 16, 2), "death_burst": (32, 32, 6), "ember_particle": (2, 2, 4),
    "cursor_reticle": (9, 9, 1),
    # UI
    "icon_parry": (16, 16, 2), "icon_dash": (16, 16, 2), "icon_ring": (20, 20, 13), "parry_fizzle": (12, 12, 4),
    # bosses (Stage 4)
    "eye_sentinel_idle": (48, 48, 4), "eye_sentinel_charge": (48, 48, 3), "eye_sentinel_hit": (48, 48, 2),
    "eye_sentinel_death": (48, 48, 6), "eye_beam": (16, 4, 2),
    "lich_mage_idle": (32, 40, 4), "lich_mage_cast": (32, 40, 4), "lich_mage_teleport_out": (32, 40, 4),
    "lich_mage_teleport_in": (32, 40, 4), "lich_mage_hit": (32, 40, 2), "lich_mage_death": (32, 40, 6),
    # the new bosses (FEATURES.bosses; dark until enabled)
    # (the Thorn Mother was redrawn in the boss art stage, tools/nglib/thorn_queen.py: the keys stay)
    "thorn_mother_idle": (48, 64, 6), "thorn_mother_cast": (48, 64, 4), "thorn_mother_hedge": (48, 64, 4), "thorn_mother_lash": (48, 64, 4),
    "thorn_mother_hit": (48, 64, 2), "thorn_mother_death": (48, 64, 6), "thorn_mother_sink": (48, 64, 6),
    "thorn_mother_emerge": (48, 64, 6),
    "toller_idle": (40, 56, 4), "toller_cast": (40, 56, 4), "toller_hit": (40, 56, 2), "toller_death": (40, 56, 6),
    "root_bloom": (16, 16, 4), "bell_ring": (32, 32, 4),
    # boss art stage (dark: drawn only in flagged runs, src/render/bossArt.ts `useNewBossArt`)
    "lich_king_idle": (40, 64, 6), "lich_king_cast": (40, 64, 4), "lich_king_grasp": (40, 64, 4),
    "lich_king_hit": (40, 64, 2), "lich_king_death": (40, 64, 6), "lich_king_teleport_out": (40, 64, 4),
    "lich_king_teleport_in": (40, 64, 4), "lich_king_soulfire": (40, 40, 6),
    "bone_hand": (16, 16, 4), "grasp_crack": (24, 24, 4),
    "toller_tp_out": (40, 56, 4), "toller_tp_in": (40, 56, 4), "toller_throw": (40, 56, 4), "toller_strike": (40, 56, 4),
    "chain_iron": (8, 8, 2), "chain_violet": (8, 8, 2), "chain_wrap_iron": (16, 16, 2), "chain_wrap_violet": (16, 16, 2),
    # pickups
    "pickup_slow_time": (12, 12, 4), "pickup_double_score": (12, 12, 4), "pickup_glow": (16, 16, 4),
    # effects v2 (src/render/fxV2.ts, tools/nglib/fx_v2.py; dark: drawn only with FX_V2 / ?fx=2)
    "fx_glow_violet": (28, 28, 3), "fx_glow_blood": (28, 28, 2), "fx_glow_hero": (36, 36, 2), "fx_glow_teal": (28, 28, 3),
    "fx_glow_gold": (28, 28, 3), "fx_light": (56, 26, 2), "fx_fog": (96, 16, 2), "fx_crack": (14, 8, 4), "fx_dust": (10, 6, 3),
    "fx_ghost_knight": (16, 16, 2), "fx_ghost_wisp": (16, 16, 2), "fx_root_tip": (10, 14, 4), "fx_ground_crack": (36, 26, 3),
}

# Gameplay sprites above; arena decor/landmark/caster sprites are defined by tools/gen_arena.py (layout-dependent).
BACKGROUNDS = {
    "arena_ground": (480, 270), "forest_far": (480, 270), "forest_mid": (480, 270), "forest_mist": (480, 270),
    "forest_near": (480, 270), "forest_overhang": (480, 270), "fog_overlay": (480, 270), "vignette": (480, 270), "vignette_outer": (480, 270),
}

# The phone-portrait shell (tools/nglib/shell.py): small tiles assembled at runtime (src/render/shellParts.ts).
# Own colour rule (validate_palette.py): body colours + amber / gold / teal lamps only, never red, ember or violet.
SHELL = {
    "shell_fill": (8, 8, 1), "shell_bezel_h": (8, 5, 2), "shell_bezel_v": (5, 8, 2), "shell_bezel_corner": (5, 5, 4),
    "shell_rivet": (3, 3, 1), "shell_screw": (5, 5, 1), "shell_rune": (10, 10, 1), "shell_grille": (4, 4, 1),
    "shell_pause": (19, 11, 1), "shell_plate_end": (4, 9, 2), "shell_plate_mid": (1, 9, 1),
    "shell_cap_l": (11, 12, 2), "shell_cap_s": (9, 10, 2), "shell_lamp": (11, 11, 10), "shell_glyph": (3, 5, 37),
}

# Boss families (stage ART-B). `validate_palette.py` checks their colour language per row: a boss BODY never uses
# blood or bright violet; violet / violet_dark only as the glow of a violet attack's cast row, blood only on the row of
# a red attack's ground cracks. `check_readability.py` reports their body contrast against the floor.
BOSS_FAMILIES = ("eye_sentinel", "lich_mage", "lich_king", "thorn_mother", "toller")
# Readability class of the new effect sprites (check_readability.py sweeps them like projectiles).
READABILITY = {"lich_king_soulfire": "violet", "chain_violet": "violet", "chain_wrap_violet": "violet", "grasp_crack": "blood"}
