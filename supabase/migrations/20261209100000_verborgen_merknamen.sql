-- Verborgen merknamen (opdracht Rick 9 december 2026): aan de kassa vindbaar op merknaam (Chanel, Gucci, ...),
-- maar de merknaam komt niet in de omschrijving, op de kassabon of op de factuur. Leeg = de standaardlijst in de app
-- (src/domain/brands.ts). Zoeken gebeurt op catalog_articles.search_text, waar de merknaam gewoon in blijft staan.
alter table settings add column if not exists hidden_brands text not null default '';
