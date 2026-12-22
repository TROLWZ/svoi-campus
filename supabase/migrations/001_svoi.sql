create schema svoi;
revoke all on schema svoi from public;
set local search_path=svoi,pg_catalog;

create table platform(id boolean primary key default true check(id), registration text not null default 'invite' check(registration in ('invite','open','closed')), allow_anon boolean not null default true);
insert into platform default values;
create table accounts(
 id uuid primary key default gen_random_uuid(), email text unique not null, hash text, factor text, last_step bigint,
 created timestamptz not null default now(), demo boolean not null default false
);
create table sessions(token text primary key, uid uuid not null references accounts on delete cascade, expires timestamptz not null, mfa boolean not null default false, pending text);
create index on sessions(uid);
create table challenges(email text not null, purpose text not null, digest text not null, expires timestamptz not null, primary key(email,purpose));
create table limits(key text primary key, n integer not null, expires timestamptz not null);
create table invite_codes(digest text primary key, label text not null, issued_by uuid references accounts on delete set null, created timestamptz default now(), expires timestamptz not null, used timestamptz);
create table roles(name text primary key);
insert into roles values('student'),('moderator'),('admin');
create table permissions(name text primary key);
insert into permissions values('moderate'),('reveal'),('manage');
create table role_permissions(role text references roles, permission text references permissions, primary key(role,permission));
insert into role_permissions values('moderator','moderate'),('admin','moderate'),('admin','manage'),('admin','reveal');
create table user_roles(uid uuid primary key references accounts on delete cascade, role text not null references roles default 'student', reveal boolean default false not null,check(not reveal or role='moderator'));
create table media(id uuid primary key default gen_random_uuid(), uploader uuid references accounts on delete cascade, created timestamptz default now(), local_bytes bytea, claimed boolean not null default false);
create index on media(uploader);
create table profiles(id uuid primary key references accounts on delete cascade, name text not null check(length(name) between 3 and 70), nick text unique not null check(nick ~ '^[a-z0-9_]{3,24}$'), cohort text not null, bio text not null default '', avatar uuid references media on delete set null, cover uuid references media on delete set null);
create table user_settings(uid uuid primary key references profiles on delete cascade, private boolean not null default false, hide_cohort boolean not null default false);
create table follows(uid uuid references profiles on delete cascade,target uuid references profiles on delete cascade,primary key(uid,target),check(uid<>target));
create index on follows(target);
create table user_blocks(uid uuid references profiles on delete cascade,target uuid references profiles on delete cascade,primary key(uid,target),check(uid<>target));
create index on user_blocks(target);
create table communities(id uuid primary key default gen_random_uuid(), name text not null, slug text unique not null check(slug ~ '^[a-z0-9_]{3,32}$'), description text not null default '', rules text not null default '', avatar uuid references media on delete set null, cover uuid references media on delete set null, closed boolean default false not null, staff_only boolean not null default false, comments_on boolean not null default true, anon boolean not null default true, approval boolean not null default false,created timestamptz default now());
create table community_roles(name text primary key);
insert into community_roles values('owner'),('admin'),('moderator'),('member');
create table community_members(gid uuid references communities on delete cascade, uid uuid references profiles on delete cascade, role text not null references community_roles default 'member',primary key(gid,uid));
create unique index single_owner on community_members(gid) where role='owner';
create index on community_members(uid);
create table community_join_requests(gid uuid references communities on delete cascade,uid uuid references profiles on delete cascade,created timestamptz default now(),primary key(gid,uid));

-- Only the public byline is stored on the post. No author id in an anonymous row.
create table posts(id uuid primary key default gen_random_uuid(), byline uuid references profiles on delete cascade, gid uuid references communities on delete cascade, body text not null check(length(body)<=5000), created timestamptz not null default now(), edited boolean not null default false, pending boolean default false not null, pinned boolean default false not null);
create index on posts(created desc,id);
create index on posts(gid,created desc);
create index on posts(byline);
create table post_owners(pid uuid primary key references posts on delete cascade, uid uuid not null references profiles on delete cascade);
create index on post_owners(uid);
create table post_images(pid uuid references posts on delete cascade, mid uuid unique not null references media, pos smallint check(pos between 0 and 9), primary key(pid,pos));
create table comments(id uuid primary key default gen_random_uuid(),pid uuid not null references posts on delete cascade,uid uuid not null references profiles on delete cascade,body text not null check(length(body) between 1 and 1500),created timestamptz default now(),parent uuid,unique(pid,id), foreign key(pid,parent) references comments(pid,id) on delete cascade);
create index on comments(uid);
create table likes(pid uuid references posts on delete cascade,uid uuid references profiles on delete cascade,primary key(pid,uid));
create table bookmarks(pid uuid references posts on delete cascade,uid uuid references profiles on delete cascade,primary key(pid,uid));
create index on bookmarks(uid);
create table notifications(id uuid primary key default gen_random_uuid(),uid uuid not null references profiles on delete cascade, message text not null, link text, seen boolean default false not null, created timestamptz default now());
create index on notifications(uid,created desc);
create table search_history(uid uuid references profiles on delete cascade, term text, created timestamptz default now(),primary key(uid,term));
create table reports(id uuid primary key default gen_random_uuid(), uid uuid references profiles on delete set null, kind text check(kind in ('post','profile','group','comment')), target uuid not null, reason text not null, status text not null default 'Новая' check(status in ('Новая','На рассмотрении','Решена','Отклонена')), created timestamptz default now(),unique(uid,kind,target));
create index on reports(status,created desc);
create table sanctions(id uuid primary key default gen_random_uuid(),uid uuid not null references profiles on delete cascade, actor uuid references profiles on delete set null,kind text not null check(kind in ('verbal','warning','anonymous','post','comment','ban','permanent')), reason text not null check(length(trim(reason))>=3), pid uuid references posts on delete set null,cid uuid references comments on delete set null, created timestamptz not null default now(), ends timestamptz, revoked timestamptz, check(ends>created),check((kind in ('verbal','warning','permanent'))=(ends is null)));
create index on sanctions(uid,kind);
create view warnings as select * from sanctions where kind in ('warning','verbal');
create view active_sanctions as select * from sanctions where revoked is null and (ends is null or ends>now());
create table appeals(id uuid primary key default gen_random_uuid(), sid uuid unique not null references sanctions on delete cascade,body text not null,created timestamptz default now(), result text, accepted boolean);
create table moderation_logs(id uuid primary key default gen_random_uuid(),actor uuid references profiles on delete set null, action text not null, target uuid, detail text, created timestamptz default now());
create table anonymous_access_logs(id uuid primary key default gen_random_uuid(),actor uuid references profiles on delete set null, pid uuid not null, reason text not null check(length(trim(reason))>=3),created timestamptz default now());
create index on anonymous_access_logs(actor,pid);
create function rights(ticket text, perm text) returns boolean language sql stable set search_path=svoi,pg_catalog as $$
 select exists(select from sessions s join user_roles r using(uid)
 where s.token=ticket and s.mfa and s.expires>now() and
 (exists(select from role_permissions where role=r.role and permission=perm) or (perm='reveal' and r.reveal))
 and not exists(select from active_sanctions b where b.uid=s.uid and b.kind in ('ban','permanent')))
$$;
create function reveal_author(ticket text, post uuid, why text) returns uuid language plpgsql set search_path=svoi,pg_catalog as $$
declare person uuid;
begin
 if not rights(ticket,'reveal') or length(trim(why))<3 then raise insufficient_privilege; end if;
 select uid into strict person from post_owners o join posts p on p.id=o.pid where p.id=post and p.byline is null;
 insert into anonymous_access_logs(actor,pid,reason) select uid,post,why from sessions where token=ticket;
 return person;
end $$;

-- The server owns the tables. No grants or permissive policies for browser roles.
do $$ declare t record;
begin
 for t in select tablename from pg_tables where schemaname='svoi' loop
 execute format('alter table svoi.%I enable row level security',t.tablename);
 end loop;
end $$;
revoke all on all tables in schema svoi from public;
revoke all on all functions in schema svoi from public;
