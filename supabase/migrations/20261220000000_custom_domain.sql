-- Move the site address used in notification emails to the custom domain.
-- Only rows still on the old GitHub Pages address are changed, so a value the
-- trainer set by hand in Email settings is kept.
alter table public.notification_settings
  alter column site_url set default 'https://jayvanibiacademy.com/';
update public.notification_settings
  set site_url = 'https://jayvanibiacademy.com/'
  where site_url = 'https://nayandataanalyst-a11y.github.io/powerbi-academy/';
