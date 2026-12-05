-- 同期コードをそのまま保存しないよう、SHA-256 にした列へ作り直す。
-- 差分だけ取れるよう (code_hash, created_at) に索引を張る。
-- 本番にはまだ記録がないので、表は作り直す。
DROP TABLE IF EXISTS sessions;
CREATE TABLE sessions (
  code_hash  TEXT    NOT NULL,          -- 同期コードの SHA-256
  id         TEXT    NOT NULL,          -- 端末で作るレコード id
  day        TEXT    NOT NULL,          -- 端末のローカル日付 YYYY-MM-DD
  ended_at   INTEGER NOT NULL,          -- 終了時刻（ミリ秒）
  minutes    INTEGER NOT NULL,
  count      INTEGER NOT NULL,
  created_at INTEGER NOT NULL,          -- サーバーに届いた時刻
  PRIMARY KEY (code_hash, id)
);
CREATE INDEX sessions_by_created ON sessions (code_hash, created_at);
