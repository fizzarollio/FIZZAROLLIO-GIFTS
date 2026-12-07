-- Public catalog: visitors may read only visible gift metadata.
grant select on table public.gifts to anon, authenticated;

drop policy if exists "Public can view visible gifts" on public.gifts;
create policy "Public can view visible gifts"
on public.gifts
for select
to anon, authenticated
using (is_visible = true);
