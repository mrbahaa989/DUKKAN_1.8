insert into permissions(code,description) values
 ('devices.manage','تسجيل الأجهزة وإيقافها')
on conflict(code) do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p where r.code in ('owner','manager') and p.code='devices.manage'
on conflict do nothing;
