-- 作業記録（1ポモドーロ = 1行。同期コードごとに分ける）
CREATE TABLE IF NOT EXISTS sessions (
  code       TEXT    NOT NULL,          -- 同期コード
  id         TEXT    NOT NULL,          -- 端末で作るレコード id
  day        TEXT    NOT NULL,          -- 端末のローカル日付 YYYY-MM-DD
  ended_at   INTEGER NOT NULL,          -- 終了時刻（ミリ秒）
  minutes    INTEGER NOT NULL,
  count      INTEGER NOT NULL,
  created_at INTEGER NOT NULL,          -- サーバーに届いた時刻
  PRIMARY KEY (code, id)
);
