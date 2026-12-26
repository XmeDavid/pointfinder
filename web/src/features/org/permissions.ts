import { OrgPermission } from '@/types/organization'

/** Every permission a club can give, in the order people read them, with its words. */
export const permissionLabels = [
  { permission: OrgPermission.OPERATE_GAMES, label: 'org.perm.operate' },
  { permission: OrgPermission.CREATE_GAMES, label: 'org.perm.create' },
  { permission: OrgPermission.DELETE_GAMES, label: 'org.perm.delete' },
  { permission: OrgPermission.INVITE_MEMBERS, label: 'org.perm.invite' },
  { permission: OrgPermission.MANAGE_PERMS, label: 'org.perm.manage' },
  { permission: OrgPermission.MANAGE_BILLING, label: 'org.perm.billing' },
  { permission: OrgPermission.MANAGE_RESOURCES, label: 'org.perm.resources' },
]
