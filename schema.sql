-- Vizyon v2 · MySQL 8 şeması
-- İçe aktarma:  mysql -u root -p < schema.sql      (veya: npm run db:init)
-- Tekrar çalıştırmak güvenlidir: tablolar yalnızca yoksa oluşturulur, veri silinmez.

CREATE DATABASE IF NOT EXISTS vizyon
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE vizyon;

-- Kullanıcılar: parola yalnızca bcrypt özeti (hash) olarak saklanır
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(32)  NOT NULL,
  email         VARCHAR(255) NOT NULL,
  password_hash CHAR(60)     NOT NULL,
  display_name  VARCHAR(64)  NOT NULL,
  avatar_color  CHAR(7)      NOT NULL DEFAULT '#ff6b4a',
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

-- Oturumlar: tarayıcıdaki çerez rastgele bir anahtardır; veritabanında yalnızca SHA-256 özeti tutulur
CREATE TABLE IF NOT EXISTS sessions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED    NOT NULL,
  token_hash  CHAR(64)        NOT NULL,
  expires_at  DATETIME        NOT NULL,
  created_at  TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY ix_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- İzleme listesi (film + dizi)
CREATE TABLE IF NOT EXISTS watchlist (
  user_id     INT UNSIGNED           NOT NULL,
  media_type  ENUM('movie','tv')     NOT NULL,
  tmdb_id     INT UNSIGNED           NOT NULL,
  title       VARCHAR(255)           NOT NULL,
  poster_path VARCHAR(255)           NULL,
  backdrop_path VARCHAR(255)         NULL,
  release_date VARCHAR(10)           NULL,
  vote_average DECIMAL(3,1)          NULL,
  added_at    TIMESTAMP              NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, media_type, tmdb_id),
  KEY ix_watchlist_added (user_id, added_at),
  CONSTRAINT fk_watchlist_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Kullanıcı puanları (1-10)
CREATE TABLE IF NOT EXISTS user_ratings (
  user_id     INT UNSIGNED       NOT NULL,
  media_type  ENUM('movie','tv') NOT NULL,
  tmdb_id     INT UNSIGNED       NOT NULL,
  rating      TINYINT UNSIGNED   NOT NULL,
  title       VARCHAR(255)       NOT NULL,
  poster_path VARCHAR(255)       NULL,
  rated_at    TIMESTAMP          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, media_type, tmdb_id),
  CONSTRAINT ck_rating_range CHECK (rating BETWEEN 1 AND 10),
  CONSTRAINT fk_ratings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- İzlenen filmler (öneri motoru ve "İzledim" düğmesi için)
CREATE TABLE IF NOT EXISTS watched_movies (
  user_id     INT UNSIGNED NOT NULL,
  tmdb_id     INT UNSIGNED NOT NULL,
  title       VARCHAR(255) NOT NULL,
  poster_path VARCHAR(255) NULL,
  watched_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, tmdb_id),
  CONSTRAINT fk_watched_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Takip edilen diziler: "İzlemeye Devam Et" için dizi özeti ve son izleme zamanı
CREATE TABLE IF NOT EXISTS tracked_shows (
  user_id         INT UNSIGNED NOT NULL,
  tv_id           INT UNSIGNED NOT NULL,
  name            VARCHAR(255) NOT NULL,
  poster_path     VARCHAR(255) NULL,
  backdrop_path   VARCHAR(255) NULL,
  total_episodes  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  last_watched_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, tv_id),
  KEY ix_tracked_recent (user_id, last_watched_at),
  CONSTRAINT fk_tracked_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Bölüm ilerlemesi: her satır izlenmiş bir bölümdür
CREATE TABLE IF NOT EXISTS episode_progress (
  user_id        INT UNSIGNED      NOT NULL,
  tv_id          INT UNSIGNED      NOT NULL,
  season_number  SMALLINT UNSIGNED NOT NULL,
  episode_number SMALLINT UNSIGNED NOT NULL,
  watched_at     TIMESTAMP         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, tv_id, season_number, episode_number),
  CONSTRAINT fk_progress_show FOREIGN KEY (user_id, tv_id) REFERENCES tracked_shows (user_id, tv_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Özel listeler (koleksiyonlar): kullanıcının kendi adlandırdığı listeler
CREATE TABLE IF NOT EXISTS custom_lists (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  name        VARCHAR(80)  NOT NULL,
  description VARCHAR(500) NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_custom_lists_name (user_id, name),
  CONSTRAINT fk_custom_lists_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Özel liste içerikleri
CREATE TABLE IF NOT EXISTS custom_list_items (
  list_id       INT UNSIGNED       NOT NULL,
  media_type    ENUM('movie','tv') NOT NULL,
  tmdb_id       INT UNSIGNED       NOT NULL,
  title         VARCHAR(255)       NOT NULL,
  poster_path   VARCHAR(255)       NULL,
  backdrop_path VARCHAR(255)       NULL,
  release_date  VARCHAR(10)        NULL,
  vote_average  DECIMAL(3,1)       NULL,
  added_at      TIMESTAMP          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (list_id, media_type, tmdb_id),
  KEY ix_custom_items_added (list_id, added_at),
  CONSTRAINT fk_custom_items_list FOREIGN KEY (list_id) REFERENCES custom_lists (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Elle seçilen kişisel izleme durumu (İzlenmedi / Devam Ediliyor / İzlendi).
-- Satır yoksa durum otomatik hesaplanır: film → watched_movies, dizi → izlenen bölüm / toplam bölüm.
CREATE TABLE IF NOT EXISTS watch_status (
  user_id     INT UNSIGNED                            NOT NULL,
  media_type  ENUM('movie','tv')                      NOT NULL,
  tmdb_id     INT UNSIGNED                            NOT NULL,
  status      ENUM('unwatched','watching','watched')  NOT NULL,
  title       VARCHAR(255)                            NOT NULL,
  poster_path VARCHAR(255)                            NULL,
  updated_at  TIMESTAMP                               NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, media_type, tmdb_id),
  CONSTRAINT fk_watch_status_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Kişisel notlar (puandan bağımsız; yalnızca kullanıcı görür)
CREATE TABLE IF NOT EXISTS user_notes (
  user_id     INT UNSIGNED       NOT NULL,
  media_type  ENUM('movie','tv') NOT NULL,
  tmdb_id     INT UNSIGNED       NOT NULL,
  note        TEXT               NOT NULL,
  updated_at  TIMESTAMP          NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, media_type, tmdb_id),
  CONSTRAINT fk_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- İsteğe bağlı: uygulama için root yerine ayrı bir MySQL kullanıcısı (parolayı değiştirip yorumları kaldırın)
-- CREATE USER IF NOT EXISTS 'vizyon_app'@'localhost' IDENTIFIED BY 'GucluBirParola!123';
-- GRANT SELECT, INSERT, UPDATE, DELETE ON vizyon.* TO 'vizyon_app'@'localhost';
-- FLUSH PRIVILEGES;
