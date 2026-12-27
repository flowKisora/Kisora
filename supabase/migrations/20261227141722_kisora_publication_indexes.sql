create index if not exists posts_author_created_idx
  on public.posts (author, created_at desc);
create index if not exists post_likes_user_id_idx
  on public.post_likes (user_id, post_id);
