-- Kassabonnen die contant zijn betaald krijgen een eigen voorvoegsel en een eigen nummerreeks per bedrijf
-- (besluit Rick 28 november 2026). Met pin betaald blijft FS-BELLA / FS-HDB en loopt gewoon door.
-- Contant: standaard FSE-BELLA (reeks FSE) en FSE-HDB (reeks FSHE), in te stellen onder Instellingen > Documentnummers.
-- De tellers (number_series) ontstaan vanzelf bij het eerste nummer. Herhaalbaar.

alter table settings add column if not exists prefix_invoice_simplified_cash text not null default 'FSE-BELLA';
alter table settings add column if not exists prefix_invoice_simplified_hdb_cash text not null default 'FSE-HDB';
