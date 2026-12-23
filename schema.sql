CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  klass TEXT NOT NULL,
  code TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  pass_hash TEXT,
  salt TEXT,
  google_sub TEXT,
  name TEXT,
  facility TEXT,
  gender TEXT,
  aura TEXT,
  UNIQUE (klass, code)
);
CREATE INDEX IF NOT EXISTS idx_players_token ON players (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_code ON players (code);
CREATE INDEX IF NOT EXISTS idx_players_google ON players (google_sub);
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
