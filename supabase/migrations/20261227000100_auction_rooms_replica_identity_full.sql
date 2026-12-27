-- Push the full committed snapshot through Supabase Realtime so clients do
-- not need to refetch it after every change. Without this, Postgres Changes
-- only carries the primary key for updates and the client must refetch.
alter table public.auction_rooms replica identity full;
