CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  klass TEXT NOT NULL,
  code TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (klass, code)
);
CREATE INDEX IF NOT EXISTS idx_players_token ON players (token_hash);
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL REFERENCES players (id),
  sc TEXT NOT NULL,
  role TEXT NOT NULL,
  mode TEXT NOT NULL,
  score INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scores_sc ON scores (sc, player_id);
