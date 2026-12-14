┌──────────────────────────────────────────────────────────────────────────────┐
│                 FLUX MULTI-FREQUENCES MEMOIRE (CMS / HOPE)                   │
└──────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [HAUTE FREQUENCE : L1_SESSION]                                               │
│  Flux temps reel (commandes, contexte actif, traces)                         │
│  Decroissance rapide (d_1 elevee) ─► Oubli / Purge si non renforce           │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │
                        ┌───────────────┴───────────────┐
                        ▼                               ▼
              [hits >= seuil_L2 ?]             [NON : retention faible]
               │               │                              │
              OUI             NON                             ▼
               │               │                     [Eviction / Purge]
               ▼               ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [MOYENNE FREQUENCE : L2_PROJECT]                                             │
│  Etat de projet, jalons, regles locales (decroissance moderee d_2)           │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │
                        ┌───────────────┴───────────────┐
                        ▼                               ▼
              [hits >= seuil_L3 ?]             [NON : reste en L2]
               │               │
              OUI             NON
               │               │
               ▼               ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ [BASSE FREQUENCE : L3_PROFILE]                                               │
│  Invariants durables, preferences, normes (decroissance tres faible / PIN)   │
└──────────────────────────────────────────────────────────────────────────────┘