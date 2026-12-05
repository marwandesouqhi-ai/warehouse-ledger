import { useEffect, useMemo, useState } from 'react'
import { formatDateDMY } from '../lib/dateUtils'
import type { Session } from '@supabase/supabase-js'
import {
    Check,
    CheckCircle2,
    Edit2,
    Eye,
    EyeOff,
    KeyRound,
    Lock,
    RefreshCw,
    Search,
    Mail,
    Send,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Trash2,
    UserCheck,
    UserPlus,
    UsersRound,
    UserX,
    X,
} from 'lucide-react'

import { matchesSearch } from '../lib/searchUtils'
import { supabase, checkIsSystemAdmin } from '../lib/supabase'
import { logAuditEvent } from '../lib/auditLogger'
import { AccessibleDialog } from '../components/AccessibleDialog'
import AccessMatrixEditor from '../components/AccessMatrixEditor'
import type { AccessMatrix } from '../lib/permissions'
import {
    isProtectedUsername,
    canDeleteUser,
    canModifyUser,
} from '../lib/protectedAccounts'
import {
    ASSIGNABLE_ROLES,
    ROLE_LABELS,
    PERMISSION_LABELS,
    type Permission,
    type EffectiveRole,
} from '../lib/permissions'
import {
    deleteUserPermanently,
    isLastActiveSystemAdmin,

    saveUserToCloud,
    syncUsersWithCloud,
    updateLocalUser,
    type LocalUser,
    type UserRole,
    type UserStatus,
} from '../lib/localUsers'
import {
    inviteSystemUser,
    resendUserInvitation,
    setUserAccountStatus,
    sendPasswordRecovery,
    fetchIdentityConsistencyReport,
    type IdentityConsistencyReport,
} from '../lib/registrationService'
import { formatEmployeeId } from '../lib/employeeIdentity'
import { notify } from '../lib/dialogs'

type UsersPageProps = {
    session?: Session | null
}

const DEPT_LABELS: Record<string, string> = { warehouse: 'المخازن', warehouses: 'المخازن', procurement: 'المشتريات', purchases: 'المشتريات' }

export default function UsersPage({ session }: UsersPageProps) {
    const isSystemAdmin = checkIsSystemAdmin(session)
    const activeUserEmail = (
        (session?.user?.app_metadata as any)?.username ||
        session?.user?.email ||
        ''
    )
    const currentSession = session

    // Check if current caller is marwan-desouky (protected System Admin)
    const isCallerProtected = isProtectedUsername(activeUserEmail) || isProtectedUsername(session?.user?.email)

    const activeUserRole = ((session?.user?.app_metadata as any)?.role as string) || ''
    const isDepartmentAdmin = activeUserRole === 'admin' || activeUserRole === 'warehouse_admin' || activeUserRole === 'procurement_admin'
    const rawDept = ((session?.user?.app_metadata as any)?.department as string) || ''
    const userDepartment = rawDept || (activeUserRole === 'warehouse_admin' ? 'المخازن' : activeUserRole === 'procurement_admin' ? 'المشتريات' : '')

    // Navigation Tab & Filter States
    const [mainTab, setMainTab] = useState<'employees' | 'add_employee' | 'security'>('employees')
    const [deptFilter, setDeptFilter] = useState<string>('all')
    const [roleFilter, setRoleFilter] = useState<string>('all')
    const [statusFilter, setStatusFilter] = useState<string>('all')

    const [requestsLoading, setRequestsLoading] = useState(true)
    const [suspendingUser, setSuspendingUser] = useState<LocalUser | null>(null)
    const [actionFeedback, setActionFeedback] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
    const [isActionLoading, setIsActionLoading] = useState(false)
    const [consistencyModalOpen, setConsistencyModalOpen] = useState(false)
    const [consistencyReport, setConsistencyReport] = useState<IdentityConsistencyReport | null>(null)
    const [consistencyLoading, setConsistencyLoading] = useState(false)

    // Local Users State
    const [localUsers, setLocalUsers] = useState<LocalUser[]>([])
    const [userSearchTerm, setUserSearchTerm] = useState('')

    // Layer 1: Hide protected System Admin marwan-desouky from all other callers
    // Layer 2: Filter by department for department admins
    const visibleLocalUsers = useMemo(() => {
        return localUsers.filter((u) => {
            if (isProtectedUsername(u.username)) {
                return isCallerProtected
            }
            if (!isSystemAdmin && isDepartmentAdmin && userDepartment) {
                const uDept = u.department || (u.role.startsWith('procurement') ? 'المشتريات' : 'المخازن')
                if (uDept !== userDepartment) return false
            }
            return true
        })
    }, [localUsers, isCallerProtected, isSystemAdmin, isDepartmentAdmin, userDepartment])

    // Invite User Form State (System Admin direct invitation)
    const [newDisplayName, setNewDisplayName] = useState('')
    const [newDepartment, setNewDepartment] = useState<'المخازن' | 'المشتريات' | 'الإدارة العامة'>('المخازن')
    const [newEmail, setNewEmail] = useState('')
    const [newRole, setNewRole] = useState<UserRole>('warehouse_employee')
    const [newAccessMatrix, setNewAccessMatrix] = useState<AccessMatrix | null>(null)
    const [newNotes, setNewNotes] = useState('')
    const [isInviting, setIsInviting] = useState(false)
    const [addSuccess, setAddSuccess] = useState('')
    const [addError, setAddError] = useState('')

    // Edit User Modal State
    const [editingUser, setEditingUser] = useState<LocalUser | null>(null)
    const [editDisplayName, setEditDisplayName] = useState('')
    const [editRole, setEditRole] = useState<UserRole>('editor')
    const [editDepartment, setEditDepartment] = useState<'المخازن' | 'المشتريات' | 'الإدارة العامة'>('المخازن')
    const [editPermissions, setEditPermissions] = useState<string[]>([])
    const [editMatrix, setEditMatrix] = useState<AccessMatrix | null>(null)
    const [editPassword, setEditPassword] = useState('')
    const [showEditPassword, setShowEditPassword] = useState(false)
    const [editStatus, setEditStatus] = useState<UserStatus>('active')
    const [editError, setEditError] = useState('')

    // Delete confirmation modal state
    const [deletingUser, setDeletingUser] = useState<LocalUser | null>(null)

    // Quick Admin Password Change Modal State
    const [pwdModalUser, setPwdModalUser] = useState<LocalUser | null>(null)
    const [modalNewPassword, setModalNewPassword] = useState('')
    const [showModalNewPassword, setShowModalNewPassword] = useState(false)
    const [pwdModalError, setPwdModalError] = useState('')
    const [pwdModalSuccess, setPwdModalSuccess] = useState('')
    const [pwdModalSaving, setPwdModalSaving] = useState(false)

    // Self Password Change State
    const [selfPasswordSaving, setSelfPasswordSaving] = useState(false)
    const [selfPasswordSuccess, setSelfPasswordSuccess] = useState('')
    const [selfPasswordError, setSelfPasswordError] = useState('')

    async function reloadUsers(): Promise<boolean> {
        setRequestsLoading(true)
        try {
            const syncedUsers = await syncUsersWithCloud()
            setLocalUsers(syncedUsers)
            return true
        } catch (err) {
            setActionFeedback({ type: 'error', message: err instanceof Error ? err.message : 'تعذر تحميل المستخدمين من الخادم.' })
            return false
        } finally {
            setRequestsLoading(false)
        }
    }

    useEffect(() => {
        let cancelled = false
        // First load: the loading flag already starts as true, so no state is set before the request resolves.
        void (async () => {
            try {
                const syncedUsers = await syncUsersWithCloud()
                if (!cancelled) setLocalUsers(syncedUsers)
            } catch (err) {
                if (!cancelled) setActionFeedback({ type: 'error', message: err instanceof Error ? err.message : 'تعذر تحميل المستخدمين من الخادم.' })
            } finally {
                if (!cancelled) setRequestsLoading(false)
            }
        })()
        const onUsersChanged = () => { void reloadUsers() }
        window.addEventListener('local-users-changed', onUsersChanged)
        return () => {
            cancelled = true
            window.removeEventListener('local-users-changed', onUsersChanged)
        }
    }, [])

    async function handleInviteUser(e: React.FormEvent) {
        e.preventDefault()
        setAddError('')
        setAddSuccess('')

        const cleanEmail = newEmail.trim().toLowerCase()
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            setAddError('يرجى إدخال بريد إلكتروني صحيح للمستخدم.')
            return
        }

        if (isProtectedUsername(cleanEmail)) {
            setAddError('هذا البريد محجوز لحساب مدير النظام الرئيسي المحمي ولا يمكن استخدامه.')
            return
        }

        if (newRole === 'system_admin') {
            setAddError('غير مصرح: مدير النظام الرئيسي (System Admin) حساب ثابت وموحد، ولا يمكن تعيين مدير نظام آخر.')
            return
        }

        const cleanName = newDisplayName.trim()
        if (!cleanName) {
            setAddError('يرجى إدخال الاسم الكامل / المسمى الوظيفي للمستخدم.')
            return
        }

        setIsInviting(true)
        try {
            const res = await inviteSystemUser({
                email: cleanEmail,
                displayName: cleanName,
                role: newRole,
                department: newDepartment,
                accessMatrix: newAccessMatrix,
                notes: newNotes,
            })

            if (!res.success) {
                setAddError(res.error || res.message || 'تعذر إنشاء الحساب وإرسال الدعوة.')
                return
            }

            await reloadUsers()
            setAddSuccess(
                `تم إنشاء الحساب وإرسال دعوة التفعيل إلى البريد الإلكتروني "${cleanEmail}" بنجاح! الرقم الوظيفي: (${res.employeeId || 'تم تخصيصه'}).`,
            )
            void logAuditEvent({
                action: `دعوة مستخدم جديد بالبريد: ${cleanEmail} (الدور: ${ROLE_LABELS[newRole as EffectiveRole] || newRole})`,
                entity_type: 'user',
                details: {
                    email: cleanEmail,
                    displayName: cleanName,
                    role: newRole,
                    department: newDepartment,
                    employeeId: res.employeeId,
                    hasCustomMatrix: Boolean(newAccessMatrix),
                },
                user: currentSession?.user,
            })
            setNewEmail('')
            setNewDisplayName('')
            setNewRole('warehouse_employee')
            setNewDepartment('المخازن')
            setNewAccessMatrix(null)
            setNewNotes('')
        } catch (err) {
            setAddError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب وإرسال الدعوة.')
        } finally {
            setIsInviting(false)
        }
    }

    function handleOpenEdit(user: LocalUser) {
        if (isProtectedUsername(user.username) && !isCallerProtected) {
            notify('غير مصرح: بيانات وهوية حساب مدير النظام الرئيسي محمية بالكامل ولا يمكن تعديلها إلا من قِبل صاحبه.')
            return
        }
        setEditingUser(user)
        setEditDisplayName(user.displayName)
        setEditRole(user.role)
        setEditDepartment((user.department as any) || (user.role.startsWith('procurement') ? 'المشتريات' : 'المخازن'))
        setEditPermissions(user.permissions || [])
        setEditMatrix(user.accessMatrix ?? null)
        setEditPassword('')
        setEditStatus(user.status)
        setEditError('')
        setShowEditPassword(false)
    }

    async function handleSaveEdit(e: React.FormEvent) {
        e.preventDefault()
        if (!editingUser) return
        setEditError('')

        const check = canModifyUser(editingUser.username, activeUserEmail, isSystemAdmin, {
            role: editRole,
            permissions: editPermissions,
        })
        if (!check.allowed) {
            setEditError(check.reason || 'تعديل غير مسموح به.')
            return
        }

        try {
            // 1. If password was provided, sync to Supabase Auth via admin-users Edge Function
            if (editPassword && editPassword.trim().length > 0) {
                if (editPassword.length < 10 || editPassword.length > 128) {
                    setEditError('كلمة المرور الجديدة يجب أن تتكون من 10 إلى 128 حرفاً.')
                    return
                }
                if (supabase && (isSystemAdmin || session)) {
                    const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('admin-users', {
                        body: {
                            action: 'change_password',
                            username: editingUser.username,
                            userId: editingUser.id,
                            newPassword: editPassword,
                            mustChangePassword: false,
                        },
                    })
                    if (edgeErr || !edgeData?.success) {
                        throw new Error(edgeErr?.message || edgeData?.error || 'تعذر تحديث كلمة المرور في خادم المصادقة.')
                    }
                }
            }

            // 2. Sync role and permissions to Supabase Auth
            if (supabase && (isSystemAdmin || session)) {
                try {
                    const matrixChanged = isSystemAdmin
                        && JSON.stringify(editMatrix) !== JSON.stringify(editingUser.accessMatrix ?? null)
                    const { data: updData, error: updErr } = await supabase.functions.invoke('admin-users', {
                        body: {
                            action: 'update_user',
                            userId: editingUser.id,
                            username: editingUser.username,
                            displayName: editDisplayName,
                            role: editRole,
                            department: editDepartment,
                            permissions: editPermissions,
                            ...(matrixChanged ? { accessMatrix: editMatrix } : {}),
                        },
                    })
                    if (matrixChanged && (updErr || !updData?.success)) {
                        throw new Error(updData?.error || updErr?.message || 'تعذر حفظ صلاحيات الصفحات والإجراءات.')
                    }
                } catch (edgeCatch) {
                    if (edgeCatch instanceof Error && edgeCatch.message.includes('صلاحيات الصفحات')) throw edgeCatch
                    console.warn('admin-users update_user fallback:', edgeCatch)
                }
            }

            const updated = updateLocalUser(editingUser.id, {
                displayName: editDisplayName,
                role: editRole,
                department: editDepartment,
                permissions: editPermissions,
                ...(isSystemAdmin ? { accessMatrix: editMatrix } : {}),
                status: editStatus,
                ...(editPassword ? { password: editPassword } : {}),
            })

            if (updated) {
                const outcome = await saveUserToCloud(updated)
                if (outcome.status === 'saved_to_cloud') {
                    setActionFeedback({
                        message: `تم حفظ تعديلات المستخدم "${editingUser.username}" سحابياً ومحلياً بنجاح.`,
                        type: 'success',
                    })
                } else {
                    setActionFeedback({
                        message: `تم حفظ التعديلات محلياً بنجاح ${outcome.error ? `(${outcome.error})` : '(في انتظار المزامنة السحابية)'}.`,
                        type: 'success',
                    })
                }
            }

            reloadUsers()
            void logAuditEvent({
                action: `تعديل بيانات وصلاحيات المستخدم: ${editingUser.username}`,
                entity_type: 'user',
                details: {
                    username: editingUser.username,
                    oldRole: editingUser.role,
                    newRole: editRole,
                    oldPermissions: editingUser.permissions,
                    newPermissions: editPermissions,
                    passwordUpdated: Boolean(editPassword),
                },
                user: currentSession?.user,
            })
            setEditingUser(null)
        } catch (err) {
            setEditError(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.')
        }
    }

    async function handleResendUserInvite(user: LocalUser) {
        if (!user.email) return
        setIsActionLoading(true)
        setActionFeedback(null)
        try {
            const res = await resendUserInvitation(user.id, user.email)
            if (res.success) {
                setActionFeedback({
                    message: res.message || `تمت إعادة إرسال رابط دعوة التفعيل إلى ${user.email} بنجاح!`,
                    type: 'success',
                })
            } else {
                setActionFeedback({
                    message: res.error || res.message || 'تعذر إعادة إرسال الدعوة.',
                    type: 'error',
                })
            }
        } catch (err) {
            setActionFeedback({
                message: err instanceof Error ? err.message : 'حدث خطأ أثناء إعادة إرسال الدعوة.',
                type: 'error',
            })
        } finally {
            setIsActionLoading(false)
        }
    }

    async function handleOpenConsistencyReport() {
        setConsistencyModalOpen(true)
        setConsistencyLoading(true)
        try {
            const res = await fetchIdentityConsistencyReport()
            if (res.success && res.report) {
                setConsistencyReport(res.report)
            }
        } catch (err) {
            console.error('Failed to load consistency report:', err)
        } finally {
            setConsistencyLoading(false)
        }
    }

    async function handleSetStatus(user: LocalUser, newStatus: 'active' | 'suspended') {
        if (isProtectedUsername(user.username)) {
            notify('غير مصرح: حساب مدير النظام الرئيسي محمي ولا يمكن تعليقه.')
            return
        }
        setIsActionLoading(true)
        setActionFeedback(null)
        try {
            const res = await setUserAccountStatus(user.id, newStatus, user.username)
            if (res.success) {
                updateLocalUser(user.id, { status: newStatus })
                reloadUsers()
                setActionFeedback({
                    message: `تم تحديث حالة حساب "${user.username}" إلى "${newStatus === 'active' ? 'نشط' : 'معلق'}".`,
                    type: 'success',
                })
                void logAuditEvent({
                    action: `تغيير حالة حساب: ${user.username} إلى ${newStatus}`,
                    entity_type: 'user',
                    details: { userId: user.id, username: user.username, newStatus },
                    user: currentSession?.user,
                })
                setSuspendingUser(null)
            } else {
                setActionFeedback({ message: res.error || 'تعذر تحديث حالة الحساب.', type: 'error' })
            }
        } catch (err) {
            setActionFeedback({ message: err instanceof Error ? err.message : 'حدث خطأ.', type: 'error' })
        } finally {
            setIsActionLoading(false)
        }
    }

    async function handleDelete(user: LocalUser) {
        const check = canDeleteUser(user.username)
        if (!check.allowed) {
            notify(check.reason || 'غير مصرح بحذف هذا المستخدم.')
            return
        }
        setIsActionLoading(true)
        setActionFeedback(null)
        try {
            await deleteUserPermanently(user.id, user)
            // The server confirmed the deletion: drop the row right away so the list never shows a deleted account,
            // even if the follow-up refresh fails.
            setLocalUsers((current) => current.filter(
                (u) => u.id !== user.id && u.username.toLowerCase() !== user.username.toLowerCase(),
            ))
            const refreshed = await reloadUsers()
            setActionFeedback(refreshed
                ? {
                    message: `تم حذف المستخدم "${user.username}" نهائياً من قاعدة البيانات ونظام المصادقة.`,
                    type: 'success',
                }
                : {
                    message: `تم حذف المستخدم "${user.username}" نهائياً، لكن تعذر تحديث القائمة من الخادم. اضغط «تحديث» للتأكد.`,
                    type: 'error',
                })
            setDeletingUser(null)
        } catch (err) {
            setActionFeedback({
                message: err instanceof Error ? err.message : 'تعذر حذف المستخدم من قاعدة البيانات.',
                type: 'error',
            })
        } finally {
            setIsActionLoading(false)
        }
    }

    function handleOpenChangePassword(user: LocalUser) {
        if (isProtectedUsername(user.username)) {
            notify('غير مصرح: لا يمكن إعادة تعيين كلمة مرور مدير النظام الرئيسي من هنا. يتم تغييرها حصرياً من قِبل صاحب الحساب من داخل جلسته الشخصية.')
            return
        }
        setPwdModalUser(user)
        setModalNewPassword('')
        setPwdModalError('')
        setPwdModalSuccess('')
        setShowModalNewPassword(false)
    }

    function handleGenerateModalPassword() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*'
        const randomValues = new Uint32Array(16)
        globalThis.crypto.getRandomValues(randomValues)
        let pwd = ''
        for (let i = 0; i < 16; i++) {
            pwd += chars.charAt(randomValues[i] % chars.length)
        }
        setModalNewPassword(pwd)
    }

    async function handleSaveUserPassword(e: React.FormEvent) {
        e.preventDefault()
        if (!pwdModalUser) return
        setPwdModalError('')
        setPwdModalSuccess('')

        if (isProtectedUsername(pwdModalUser.username)) {
            setPwdModalError('غير مصرح: حساب مدير النظام الرئيسي محمي ضد تغيير كلمة المرور عبر لوحة الإدارة.')
            return
        }

        if (!modalNewPassword || modalNewPassword.length < 10) {
            setPwdModalError('كلمة المرور يجب أن لا تقل عن 10 أحرف أو أرقام للأمان.')
            return
        }

        try {
            setPwdModalSaving(true)

            // Sync new password exclusively to Supabase Auth via admin-users Edge Function (never persist plaintext passwords locally)
            if (supabase && (isSystemAdmin || session)) {
                const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('admin-users', {
                    body: {
                        action: 'change_password',
                        username: pwdModalUser.username,
                        userId: pwdModalUser.id,
                        newPassword: modalNewPassword,
                        mustChangePassword: true,
                    },
                })
                if (edgeErr || !edgeData?.success) {
                    throw new Error(edgeErr?.message || edgeData?.error || 'تعذر تحديث كلمة المرور في خادم المصادقة.')
                }
            }

            reloadUsers()
            setPwdModalSuccess(`تم تحديث كلمة المرور للمستخدم "${pwdModalUser.username}" بنجاح! يمكنه تسجيل الدخول بها فوراً.`)
            void logAuditEvent({
                action: `تغيير كلمة مرور المستخدم: ${pwdModalUser.username}`,
                entity_type: 'user',
                details: { username: pwdModalUser.username },
                user: currentSession?.user,
            })
            setTimeout(() => {
                setPwdModalUser(null)
            }, 1200)
        } catch (err) {
            setPwdModalError(err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.')
        } finally {
            setPwdModalSaving(false)
        }
    }

    async function handleSaveSelfPassword() {
        setSelfPasswordError('')
        setSelfPasswordSuccess('')
        const email = String(session?.user?.email || '').trim().toLowerCase()
        if (!email || !email.includes('@')) {
            setSelfPasswordError('لا يوجد بريد إلكتروني مسجل لحسابك.')
            return
        }

        setSelfPasswordSaving(true)
        try {
            const res = await sendPasswordRecovery({ email })
            if (!res.success) throw new Error(res.error || res.message)
            setSelfPasswordSuccess(`تم إرسال رابط تغيير كلمة المرور إلى ${email}. الرابط صالح لمدة 15 دقيقة.`)
            void logAuditEvent({
                action: `طلب تغيير كلمة المرور الشخصية عبر البريد`,
                entity_type: 'user',
                details: { username: activeUserEmail },
                user: currentSession?.user,
            })
        } catch (err) {
            setSelfPasswordError(err instanceof Error ? err.message : 'تعذر إرسال رابط تغيير كلمة المرور.')
        } finally {
            setSelfPasswordSaving(false)
        }
    }

    const filteredUsers = useMemo(() => {
        return visibleLocalUsers.filter((u) => {
            if (deptFilter !== 'all' && (u.department || 'المخازن') !== deptFilter) return false
            if (roleFilter !== 'all' && u.role !== roleFilter) return false
            if (statusFilter !== 'all' && u.status !== statusFilter) return false
            if (!userSearchTerm.trim()) return true
            const roleArabic = ROLE_LABELS[u.role as EffectiveRole] || u.role
            const statusArabic = u.status === 'active' ? 'نشط مفعل' : u.status === 'suspended' ? 'معلق موقوف' : 'بانتظار التفعيل'
            return matchesSearch([
                u.username,
                u.displayName,
                u.employeeId || '',
                u.email || '',
                u.department || '',
                u.role,
                roleArabic,
                statusArabic,
            ], userSearchTerm)
        })
    }, [visibleLocalUsers, userSearchTerm, deptFilter, roleFilter, statusFilter])

    const pendingInvitationsCount = useMemo(
        () => visibleLocalUsers.filter((u) => u.status === 'pending_activation').length,
        [visibleLocalUsers],
    )

    const activeUsersCount = visibleLocalUsers.filter((u) => u.status === 'active').length

    if (!isSystemAdmin) {
        return (
            <section className="page-stack users-page">
                <header className="page-intro">
                    <div className="page-intro-icon modal-icon-danger">
                        <ShieldAlert size={22} />
                    </div>
                    <div>
                        <p className="eyebrow text-bad">منطقة إدارة مقيدة</p>
                        <h2>المستخدمون والصلاحيات</h2>
                        <p>خاص ومقتصر على مدير النظام (System Admin) ومدراء الأقسام المصرح لهم.</p>
                    </div>
                </header>

                <div className="card-surface users-restricted-panel">
                    <div className="users-restricted-icon-box">
                        <ShieldAlert size={34} />
                    </div>
                    <h3 className="modal-lead-text text-lg">
                        صلاحية وصول مقيدة لمدير النظام فقط
                    </h3>
                    <p className="text-muted mb-5 leading-normal">
                        عذراً، إدارة المستخدمين والاطلاع على حساباتهم وتغيير كلمات المرور مخصصة حصرياً لحسابات <strong>مدير النظام (System Administrator)</strong> لحماية سرية وأمان الحسابات.
                    </p>
                </div>
            </section>
        )
    }

    return (
        <section className="page-stack users-page">
            <header className="page-intro">
                <div className="page-intro-icon">
                    <UsersRound size={22} />
                </div>
                <div>
                    <p className="eyebrow">إدارة الوصول والأمان والهوية الموحدة</p>
                    <h2>المستخدمون وسجل الموظفين</h2>
                    <p>إدارة حسابات الموظفين، إرسال دعوات التفعيل بالبريد الإلكتروني، وتحديد الأدوار الوظيفية والصلاحيات.</p>
                </div>
            </header>

            {/* KPI Summary Block */}
            <div className="kpi-block users-kpi-container">
                <div className="kpi-item tone-primary">
                    <span className="kpi-icon"><UsersRound size={18} /></span>
                    <div className="kpi-data">
                        <span className="kpi-label">إجمالي الموظفين</span>
                        <strong className="kpi-val tabular-nums">{requestsLoading && localUsers.length === 0 ? '—' : visibleLocalUsers.length}</strong>
                        <span className="kpi-sub">حسابات مسجلة بالنظام</span>
                    </div>
                </div>

                <div className="kpi-item tone-good">
                    <span className="kpi-icon"><UserCheck size={18} /></span>
                    <div className="kpi-data">
                        <span className="kpi-label">الحسابات المفعلة</span>
                        <strong className="kpi-val tabular-nums">{requestsLoading && localUsers.length === 0 ? '—' : activeUsersCount}</strong>
                        <span className="kpi-sub">حسابات نشطة وجاهزة للدخول</span>
                    </div>
                </div>

                <button
                    type="button"
                    className="kpi-item tone-warn text-start w-full cursor-pointer"
                    onClick={() => {
                        setMainTab('employees')
                        setStatusFilter('pending_activation')
                    }}
                   
                >
                    <span className="kpi-icon"><Mail size={18} /></span>
                    <div className="kpi-data">
                        <span className="kpi-label">دعوات بانتظار التفعيل</span>
                        <strong className={`kpi-val tabular-nums ${pendingInvitationsCount > 0 ? 'text-danger' : ''}`}>
                            {pendingInvitationsCount}
                        </strong>
                        <span className="kpi-sub">اضغط لتصفية الحسابات المعلقة</span>
                    </div>
                </button>

                <div className="kpi-item tone-neutral">
                    <span className="kpi-icon"><ShieldCheck size={18} /></span>
                    <div className="kpi-data">
                        <span className="kpi-label">صلاحية حسابك الحالي</span>
                        <strong className="kpi-val">
                            {isSystemAdmin ? 'مدير النظام (Admin)' : 'مستخدم مسجل'}
                        </strong>
                        <span className="kpi-sub">{currentSession?.user?.email ?? 'غير مسجل'}</span>
                    </div>
                </div>
            </div>

            {/* Action Feedback Banner */}
            {actionFeedback && (
                <div
                    className={`inline-message users-alert-banner ${actionFeedback.type === 'success' ? 'success' : 'error'}`}
                    role="alert"
                >
                    <div className="users-alert-content">
                        {actionFeedback.type === 'success' ? <CheckCircle2 size={18} /> : <ShieldAlert size={18} />}
                        <span>{actionFeedback.message}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActionFeedback(null)}
                        className="users-icon-action-btn"
                        aria-label="إغلاق التنبيه"
                        title="إغلاق"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* Navigation Tabs Bar */}
            <div className="users-nav-tabs-bar" role="tablist">
                <button
                    type="button"
                    role="tab"
                    aria-selected={mainTab === 'employees'}
                    onClick={() => setMainTab('employees')}
                    className={`users-nav-tab-btn ${mainTab === 'employees' ? 'active' : ''}`}
                >
                    <UsersRound size={17} />
                    <span>دليل الموظفين والحسابات</span>
                    <span className="badge-pill">{visibleLocalUsers.length}</span>
                </button>

                {isSystemAdmin && (
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mainTab === 'add_employee'}
                        onClick={() => setMainTab('add_employee')}
                        className={`users-nav-tab-btn ${mainTab === 'add_employee' ? 'active' : ''}`}
                    >
                        <UserPlus size={17} />
                        <span>دعوة موظف جديد</span>
                    </button>
                )}

                <button
                    type="button"
                    role="tab"
                    aria-selected={mainTab === 'security'}
                    onClick={() => setMainTab('security')}
                    className={`users-nav-tab-btn ${mainTab === 'security' ? 'active' : ''}`}
                >
                    <KeyRound size={17} />
                    <span>أمان الحساب وكلمة المرور</span>
                </button>
            </div>

            {/* Tab: Invite New Employee Directly */}
            {mainTab === 'add_employee' && isSystemAdmin && (
                <div className="card-surface settings-section users-section-panel">
                    <div className="users-panel-head">
                        <div>
                            <h3 className="users-panel-title">
                                <UserPlus size={20} color="var(--accent)" />
                                إنشاء حساب وإرسال دعوة لموظف جديد
                            </h3>
                            <span className="users-panel-desc">
                                أدخل البريد الإلكتروني للموظف وحدد دوره الوظيفي وصلاحياته، وسيُرسل النظام رابط دعوة لإنشاء كلمة المرور والدخول مباشرة
                            </span>
                        </div>
                        <button
                            type="button"
                            className="secondary-btn users-action-btn"
                            onClick={() => setMainTab('employees')}
                        >
                            العودة لدليل الموظفين
                        </button>
                    </div>

                    <form onSubmit={handleInviteUser} className="users-form-col">
                        <div className="user-form-grid">
                            <label className="user-field-group">
                                <span>البريد الإلكتروني للموظف <span className="req-star">*</span></span>
                                <input
                                    type="email"
                                    dir="ltr"
                                    value={newEmail}
                                    onChange={(e) => setNewEmail(e.target.value)}
                                    placeholder="employee@company.com"
                                    required
                                    disabled={isInviting}
                                    className="user-field-input text-ltr"
                                />
                            </label>

                            <label className="user-field-group">
                                <span>الاسم الكامل / المسمى الوظيفي <span className="req-star">*</span></span>
                                <input
                                    type="text"
                                    value={newDisplayName}
                                    onChange={(e) => setNewDisplayName(e.target.value)}
                                    placeholder="مثال: م. أحمد عبد الرحمن - أمين العهدة"
                                    required
                                    disabled={isInviting}
                                    className="user-field-input"
                                />
                            </label>

                            <label className="user-field-group">
                                <span>الدور الوظيفي <span className="req-star">*</span></span>
                                <select
                                    value={newRole}
                                    onChange={(e) => {
                                        const selected = e.target.value as UserRole
                                        setNewRole(selected)
                                        if (selected.startsWith('procurement') || selected === 'purchasing_staff') {
                                            setNewDepartment('المشتريات')
                                        } else if (selected.startsWith('warehouse') || selected === 'editor') {
                                            setNewDepartment('المخازن')
                                        }
                                    }}
                                    disabled={isInviting}
                                    className="user-field-input"
                                >
                                    {ASSIGNABLE_ROLES.filter((r) => r.value !== 'system_admin').map((r) => (
                                        <option key={r.value} value={r.value}>{r.label}</option>
                                    ))}
                                </select>
                            </label>

                            <label className="user-field-group">
                                <span>القسم التابع له <span className="req-star">*</span></span>
                                <select
                                    value={newDepartment}
                                    onChange={(e) => setNewDepartment(e.target.value as 'المخازن' | 'المشتريات' | 'الإدارة العامة')}
                                    disabled={isInviting}
                                    className="user-field-input"
                                >
                                    <option value="المخازن">المخازن (Warehouse)</option>
                                    <option value="المشتريات">المشتريات (Procurement)</option>
                                    <option value="الإدارة العامة">الإدارة العامة (General Admin)</option>
                                </select>
                            </label>

                            <label className="user-field-group">
                                <span>ملاحظات (اختياري)</span>
                                <input
                                    type="text"
                                    value={newNotes}
                                    onChange={(e) => setNewNotes(e.target.value)}
                                    placeholder="أي ملاحظات وظيفية إضافية..."
                                    disabled={isInviting}
                                    className="user-field-input"
                                />
                            </label>
                        </div>

                        <AccessMatrixEditor value={newAccessMatrix} onChange={setNewAccessMatrix} disabled={isInviting} />

                        <div className="inline-message info" role="note">
                            <Mail size={16} />
                            <span>
                                سيتم إنشاء الحساب بحالة <strong>بانتظار التفعيل</strong> وإرسال رابط دعوة آمن لمرة واحدة إلى بريد الموظف لتعيين كلمة المرور الخاصة به والدخول إلى النظام مباشرة.
                            </span>
                        </div>

                        <div className="users-btn-submit-row">
                            <button type="submit" className="primary-btn" disabled={isInviting}>
                                <Mail size={17} />
                                {isInviting ? 'جارٍ إنشاء الحساب وإرسال الدعوة...' : 'إنشاء الحساب وإرسال الدعوة'}
                            </button>
                            <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => setMainTab('employees')}
                                disabled={isInviting}
                            >
                                إلغاء
                            </button>
                        </div>
                    </form>

                    {addSuccess && (
                        <div className="inline-message success" role="status">
                            <div className="users-alert-content">
                                <CheckCircle2 size={18} />
                                <span>{addSuccess}</span>
                            </div>
                            <div className="users-alert-actions">
                                <button
                                    type="button"
                                    className="primary-btn"
                                    onClick={() => setMainTab('employees')}
                                >
                                    عرض في دليل الموظفين
                                </button>
                            </div>
                        </div>
                    )}

                    {addError && (
                        <div className="inline-message error" role="alert">
                            {addError}
                        </div>
                    )}
                </div>
            )}

            {/* Tab 1: Employee Directory */}
            {mainTab === 'employees' && (
                <div className="card-surface users-section-card">
                    <div className="users-section-head">
                        <div>
                            <h3 className="users-section-title">
                                <UsersRound size={19} color="var(--accent)" />
                                دليل الموظفين والحسابات المسجلة
                            </h3>
                            <span className="users-section-subtitle">قائمة الحسابات، الأقسام، أكواد الموظفين الفريدة (Unique ID)، وحالة التفعيل</span>
                        </div>
                    </div>

                    {/* Search & Actions Toolbar */}
                    <div className="users-filter-row">
                        <div className="users-filter-group">
                            <select
                                value={deptFilter}
                                onChange={(e) => setDeptFilter(e.target.value)}
                                className="user-field-input users-filter-select"
                                aria-label="تصفية حسب القسم"
                            >
                                <option value="all">كل الأقسام</option>
                                <option value="المخازن">المخازن</option>
                                <option value="المشتريات">المشتريات</option>
                                <option value="الإدارة العامة">الإدارة العامة</option>
                            </select>

                            <select
                                value={roleFilter}
                                onChange={(e) => setRoleFilter(e.target.value)}
                                className="user-field-input users-filter-select"
                                aria-label="تصفية حسب الصلاحية"
                            >
                                <option value="all">كل الصلاحيات</option>
                                {ASSIGNABLE_ROLES.map((r) => (
                                    <option key={r.value} value={r.value}>{r.label}</option>
                                ))}
                            </select>

                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="user-field-input users-filter-select"
                                aria-label="تصفية حسب حالة الحساب"
                            >
                                <option value="all">كل الحالات</option>
                                <option value="active">نشط ومفعل</option>
                                <option value="pending_activation">معلق / بانتظار التفعيل</option>
                                <option value="suspended">موقوف مؤقتاً</option>
                            </select>

                            <div className="toolbar-search">
                                <input
                                    type="search"
                                    placeholder="بحث بالاسم، الكود، المعرف..."
                                    value={userSearchTerm}
                                    onChange={(e) => setUserSearchTerm(e.target.value)}
                                    aria-label="بحث في دليل الموظفين"
                                />
                                <Search size={15} />
                            </div>

                            <button
                                type="button"
                                className="secondary-btn users-action-btn"
                                onClick={() => void reloadUsers()}
                                disabled={requestsLoading}
                                aria-label="تحديث قائمة الموظفين والحسابات"
                            >
                                <RefreshCw size={14} className={requestsLoading ? 'animate-spin' : ''} />
                                تحديث
                            </button>

                            {isSystemAdmin && (
                                <button
                                    type="button"
                                    className="secondary-btn users-action-btn"
                                    onClick={() => void handleOpenConsistencyReport()}
                                    title="فحص تشخيصي للقراءة فقط لتكامل حسابات الموظفين والهويات"
                                    aria-label="تقرير تكامل الهويات: مطابقة الهويات الوظيفية"
                                >
                                    <ShieldCheck size={14} color="var(--accent)" />
                                    تقرير تكامل الهويات
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="table-responsive">
                            <table className="custody-table">
                                <thead>
                                    <tr>
                                        <th>م</th>
                                        <th>كود الموظف (Unique ID)</th>
                                        <th>اسم المستخدم</th>
                                        <th>الاسم والبريد</th>
                                        <th>القسم والصلاحية</th>
                                        <th>حالة الحساب</th>
                                        <th>تاريخ الإنشاء</th>
                                        {isSystemAdmin && <th className="actions-header">الإجراءات</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredUsers.length === 0 ? (
                                        <tr>
                                            <td colSpan={isSystemAdmin ? 8 : 7} className="empty-message-cell">
                                                لا توجد حسابات موظفين مطابقة للبحث أو الفلتر
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredUsers.map((user, idx) => (
                                            <tr key={user.id}>
                                                <td className="tabular-nums text-muted">{idx + 1}</td>
                                                <td>
                                                    {user.employeeId ? (
                                                        <span className="users-unique-id">
                                                            {formatEmployeeId(user.employeeId)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted">—</span>
                                                    )}
                                                </td>
                                                <td>
                                                    <strong className="user-username-label">
                                                        {user.username}
                                                    </strong>
                                                    {(user.username === currentSession?.user?.email || user.username === activeUserEmail) && (
                                                        <span className="badge badge--info self-badge">
                                                            أنت
                                                        </span>
                                                    )}
                                                </td>
                                                <td>
                                                    <div className="user-name-email-wrap">
                                                        <span className="user-fullname">{user.displayName || '—'}</span>
                                                        {user.email && (
                                                            <span className="user-email-text">
                                                                {user.email}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div className="user-dept-role-wrap">
                                                        <span className="users-dept-chip">
                                                            {DEPT_LABELS[String(user.department || '').toLowerCase()] || user.department || 'المخازن'}
                                                        </span>
                                                        <span className="users-role-chip">
                                                            {ROLE_LABELS[user.role as EffectiveRole] || user.role}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td>
                                                    <span className={`badge ${user.status === 'active' ? 'badge--ok' : user.status === 'suspended' ? 'badge--bad' : 'badge--warn'}`}>
                                                        {user.status === 'active'
                                                            ? 'نشط مفعل'
                                                            : user.status === 'suspended'
                                                                ? 'موقوف مؤقتاً'
                                                                : 'بانتظار التفعيل'}
                                                    </span>
                                                </td>
                                                <td className="tabular-nums text-muted">
                                                    {user.createdAt ? formatDateDMY(user.createdAt) : '—'}
                                                </td>
                                                {isSystemAdmin && (
                                                    <td className="actions-cell">
                                                        <div className="action-buttons-wrap">
                                                            <button
                                                                type="button"
                                                                className="action-icon-btn edit-btn"
                                                                onClick={() => handleOpenChangePassword(user)}
                                                                title="تغيير كلمة المرور لهذا المستخدم"
                                                                aria-label={`تغيير كلمة المرور للمستخدم ${user.username}`}
                                                            >
                                                                <KeyRound size={15} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="action-icon-btn edit-btn"
                                                                onClick={() => handleOpenEdit(user)}
                                                                title="تعديل بيانات وصلاحيات المستخدم"
                                                                aria-label={`تعديل المستخدم ${user.username}`}
                                                            >
                                                                <Edit2 size={15} />
                                                            </button>
                                                            {user.status === 'pending_activation' && user.email && (
                                                                <button
                                                                    type="button"
                                                                    className="action-icon-btn"
                                                                    onClick={() => void handleResendUserInvite(user)}
                                                                    disabled={isActionLoading}
                                                                    title="إعادة إرسال رابط دعوة التفعيل إلى البريد الإلكتروني"
                                                                    aria-label={`إعادة إرسال الدعوة للمستخدم ${user.email}`}
                                                                >
                                                                    <Mail size={15} />
                                                                </button>
                                                            )}
                                                            {user.email && user.status === 'active' && (
                                                                <button
                                                                    type="button"
                                                                    className="action-icon-btn"
                                                                    onClick={async () => {
                                                                        try {
                                                                            const res = await sendPasswordRecovery({ email: user.email, userId: user.id })
                                                                            setActionFeedback({ message: res.message, type: res.success ? 'success' : 'error' })
                                                                        } catch {
                                                                            setActionFeedback({ message: 'تعذر إرسال رابط استعادة كلمة المرور', type: 'error' })
                                                                        }
                                                                    }}
                                                                    title="إرسال رابط تعيين أو استعادة كلمة المرور للبريد الإلكتروني"
                                                                    aria-label={`إرسال رابط تعيين كلمة المرور للمستخدم ${user.username}`}
                                                                >
                                                                    <Send size={15} />
                                                                </button>
                                                            )}
                                                            {!isProtectedUsername(user.username) && (
                                                                <button
                                                                    type="button"
                                                                    className={`action-icon-btn ${user.status === 'suspended' ? 'text-ok' : 'text-warn'}`}
                                                                    onClick={() => {
                                                                        if (user.status === 'suspended') {
                                                                            void handleSetStatus(user, 'active')
                                                                        } else {
                                                                            setSuspendingUser(user)
                                                                        }
                                                                    }}
                                                                    title={user.status === 'suspended' ? 'إعادة تنشيط الحساب' : 'تعليق وإيقاف الحساب'}
                                                                    aria-label={user.status === 'suspended' ? `إعادة تنشيط حساب ${user.username}` : `تعليق حساب ${user.username}`}
                                                                >
                                                                    {user.status === 'suspended' ? <UserCheck size={15} /> : <UserX size={15} />}
                                                                </button>
                                                            )}
                                                            {!isLastActiveSystemAdmin(user.id, localUsers) && !isProtectedUsername(user.username) && user.username.toLowerCase() !== 'admin' ? (
                                                                <button
                                                                    type="button"
                                                                    className="action-icon-btn delete-btn"
                                                                    onClick={() => setDeletingUser(user)}
                                                                    title="حذف المستخدم"
                                                                    aria-label={`حذف المستخدم ${user.username}`}
                                                                >
                                                                    <Trash2 size={15} />
                                                                </button>
                                                            ) : (
                                                                <span
                                                                    className="users-protected-badge"
                                                                    title="حساب محمي بشكل دائم ضد الحذف"
                                                                >
                                                                    <ShieldCheck size={16} />
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                )}
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
            )}

            {/* Tab 4: Current User Password Change & Security Section */}
            {mainTab === 'security' && (
                <div className="card-surface settings-section users-section-panel">
                    <div className="users-panel-head">
                        <div>
                            <h3 className="users-panel-title">
                                <KeyRound size={20} color="var(--accent)" />
                                أمان الحساب وتغيير كلمة المرور
                            </h3>
                            <span className="users-panel-desc">
                                إدارة أمان حسابك الشخصي ({activeUserEmail}) وتعيين كلمة مرور جديدة لتسجيل الدخول بها لاحقاً
                            </span>
                        </div>
                    </div>

                    <div className="users-security-user-badge">
                        <div className="flex items-center gap-3">
                            <div className="modal-title-icon modal-icon-accent rounded-full">
                                <ShieldCheck size={22} />
                            </div>
                            <div>
                                <strong className="font-sm block text-ink">
                                    {activeUserEmail}
                                </strong>
                                <span className="font-xs text-muted">
                                    الدور الحالي: {isSystemAdmin ? 'مدير النظام الرئيسي' : (ROLE_LABELS[activeUserRole as EffectiveRole] || activeUserRole || 'موظف')}
                                </span>
                            </div>
                        </div>
                        <span className="badge badge--ok">
                            <CheckCircle2 size={13} /> جلسة موثقة ونشطة
                        </span>
                    </div>

                    <div className="users-security-box">
                        <p className="font-sm text-muted">
                            لأمان حسابك، يتم تغيير كلمة المرور عبر رابط يُرسل إلى بريدك الإلكتروني المسجل{session?.user?.email ? ` (${session.user.email})` : ''}.
                        </p>

                        <div className="users-btn-submit-row">
                            <button
                                type="button"
                                className="primary-btn"
                                onClick={handleSaveSelfPassword}
                                disabled={selfPasswordSaving}
                            >
                                <Lock size={16} />
                                {selfPasswordSaving ? 'جارٍ الإرسال...' : 'إرسال رابط تغيير كلمة المرور'}
                            </button>
                        </div>
                    </div>

                    {selfPasswordSuccess && (
                        <div className="inline-message success users-security-box mt-4" role="status">
                            <CheckCircle2 size={16} /> {selfPasswordSuccess}
                        </div>
                    )}

                    {selfPasswordError && (
                        <div className="inline-message error users-security-box mt-4" role="alert">
                            {selfPasswordError}
                        </div>
                    )}
                </div>
            )}

            {/* Edit User Modal */}
            {editingUser && (
                <AccessibleDialog
                    isOpen={true}
                    onClose={() => setEditingUser(null)}
                    titleId="edit-user-modal-title"
                    dialogClassName="modal-dialog modal-dialog-form modal-dialog-md"
                >
                    <div className="modal-header">
                        <div className="modal-title-wrap">
                            <div className="modal-title-icon modal-icon-accent">
                                <Edit2 size={18} />
                            </div>
                            <div>
                                <h3 id="edit-user-modal-title">تعديل بيانات المستخدم: {editingUser.username}</h3>
                                <span className="modal-subtitle">تعديل الصلاحيات أو كلمة المرور</span>
                            </div>
                        </div>
                        <button type="button" className="modal-close-btn" onClick={() => setEditingUser(null)} aria-label="إغلاق النافذة">
                            <X size={18} />
                        </button>
                    </div>

                        <div className="modal-body">
                            <form onSubmit={handleSaveEdit} className="form-label-block">
                                <label className="form-label-block">
                                    الاسم الكامل / الصفة
                                    <input
                                        type="text"
                                        value={editDisplayName}
                                        onChange={(e) => setEditDisplayName(e.target.value)}
                                        className="form-input-themed"
                                    />
                                </label>

                                <label className="form-label-block">
                                    الصلاحية {editingUser && isLastActiveSystemAdmin(editingUser.id, localUsers) && <span className="protect-badge">(آخر مدير نظام نشط محمي ضد خفض الصلاحيات)</span>}
                                    <select
                                        value={editRole}
                                        onChange={(e) => setEditRole(e.target.value as UserRole)}
                                        disabled={editingUser ? isLastActiveSystemAdmin(editingUser.id, localUsers) : false}
                                        className="form-input-themed"
                                    >
                                        {ASSIGNABLE_ROLES.map((r) => (
                                            <option key={r.value} value={r.value}>{r.label}</option>
                                        ))}
                                    </select>
                                </label>

                                <label className="form-label-block">
                                    القسم التابع له
                                    <select
                                        value={editDepartment}
                                        onChange={(e) => setEditDepartment(e.target.value as any)}
                                        className="form-input-themed"
                                    >
                                        <option value="المخازن">المخازن (Warehouse)</option>
                                        <option value="المشتريات">المشتريات (Procurement)</option>
                                        <option value="الإدارة العامة">الإدارة العامة (General Admin)</option>
                                    </select>
                                </label>

                                <div className="info-grid-box">
                                    <span className="font-sm font-semibold block mb-1 text-ink">
                                        صلاحيات استثنائية إضافية:
                                    </span>
                                    <div className="flex flex-col gap-2">
                                        {(['view_audit', 'view_settings', 'manage_records'] as Permission[]).map((p) => (
                                            <label key={p} className="flex items-center gap-1 font-xs cursor-pointer text-ink">
                                                <input
                                                    type="checkbox"
                                                    checked={editPermissions.includes(p)}
                                                    onChange={(e) => {
                                                        if (e.target.checked) setEditPermissions([...editPermissions, p])
                                                        else setEditPermissions(editPermissions.filter(x => x !== p))
                                                    }}
                                                    className="accent-checkbox"
                                                />
                                                <span>{PERMISSION_LABELS[p]}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>

                                {isSystemAdmin && !isProtectedUsername(editingUser.username) && (
                                    <AccessMatrixEditor value={editMatrix} onChange={setEditMatrix} />
                                )}

                                <label className="form-label-block">
                                    تغيير كلمة المرور (اتركه فارغاً للإبقاء على الحالية)
                                    <div className="input-icon-wrapper">
                                        <input
                                            type={showEditPassword ? 'text' : 'password'}
                                            value={editPassword}
                                            onChange={(e) => setEditPassword(e.target.value)}
                                            placeholder="اتركه فارغاً لعدم التغيير"
                                            className="form-input-themed input-with-end-padding"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowEditPassword(!showEditPassword)}
                                            className="input-action-btn"
                                            aria-label={showEditPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                                        >
                                            {showEditPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                        </button>
                                    </div>
                                </label>

                                <label className="form-label-block">
                                    حالة الحساب {editingUser && isLastActiveSystemAdmin(editingUser.id, localUsers) && <span className="protect-badge">(نشط دائماً ومحمي ضد التعطيل)</span>}
                                    <select
                                        value={editStatus}
                                        onChange={(e) => setEditStatus(e.target.value as 'active' | 'pending_activation')}
                                        disabled={editingUser ? isLastActiveSystemAdmin(editingUser.id, localUsers) : false}
                                        className="form-input-themed"
                                    >
                                        <option value="active">مفعل ونشط فوراً (Active)</option>
                                        <option value="pending_activation">معلق بانتظار التفعيل (Pending)</option>
                                    </select>
                                </label>

                                {editError && <div className="inline-message error">{editError}</div>}

                                <div className="form-actions mt-2">
                                    <button type="button" className="secondary-btn" onClick={() => setEditingUser(null)}>
                                        إلغاء
                                    </button>
                                    <button type="submit" className="primary-btn">
                                        حفظ التعديلات
                                    </button>
                                </div>
                            </form>
                        </div>
                </AccessibleDialog>
            )}

            {/* Delete Confirmation Modal */}
            {deletingUser && (
                <AccessibleDialog
                    isOpen={true}
                    role="alertdialog"
                    onClose={() => setDeletingUser(null)}
                    titleId="delete-user-modal-title"
                    dialogClassName="modal-dialog modal-dialog-sm"
                >
                    <div className="modal-header">
                        <div className="modal-title-wrap">
                            <div className="modal-title-icon modal-icon-danger">
                                <Trash2 size={18} />
                            </div>
                            <div>
                                <h3 id="delete-user-modal-title">تأكيد حذف المستخدم</h3>
                                <span className="modal-subtitle">إلغاء وصول المستخدم للنظام</span>
                            </div>
                        </div>
                        <button type="button" className="modal-close-btn" onClick={() => setDeletingUser(null)} aria-label="إغلاق النافذة">
                            <X size={18} />
                        </button>
                    </div>

                    <div className="modal-body modal-body-pad">
                        <p className="modal-lead-text">
                            هل أنت متأكد من رغبتك في حذف حساب المستخدم <strong>"{deletingUser.username}"</strong>؟
                        </p>
                        <p className="modal-help-text">
                            لن يتمكن هذا المستخدم من تسجيل الدخول إلى النظام بعد الحذف.
                        </p>

                        <div className="form-actions mt-4">
                            <button type="button" className="secondary-btn" onClick={() => setDeletingUser(null)}>
                                إلغاء
                            </button>
                            <button
                                type="button"
                                className="primary-btn btn-danger-action"
                                onClick={() => handleDelete(deletingUser)}
                            >
                                تأكيد الحذف
                            </button>
                        </div>
                    </div>
                </AccessibleDialog>
            )}

            {/* Quick Admin Password Change Modal */}
            {pwdModalUser && (
                <AccessibleDialog
                    isOpen={true}
                    onClose={() => setPwdModalUser(null)}
                    titleId="pwd-user-modal-title"
                    dialogClassName="modal-dialog modal-dialog-sm"
                >
                    <div className="modal-header">
                        <div className="modal-title-wrap">
                            <div className="modal-title-icon modal-icon-accent">
                                <KeyRound size={18} />
                            </div>
                            <div>
                                <h3 id="pwd-user-modal-title">تغيير كلمة مرور المستخدم</h3>
                                <span className="modal-subtitle">المستخدم: {pwdModalUser.username} ({pwdModalUser.displayName})</span>
                            </div>
                        </div>
                        <button type="button" className="modal-close-btn" onClick={() => setPwdModalUser(null)} aria-label="إغلاق النافذة">
                            <X size={18} />
                        </button>
                    </div>

                    <div className="modal-body modal-body-pad">
                        <form onSubmit={handleSaveUserPassword} className="form-label-block">
                            <label className="form-label-block">
                                <div className="flex justify-between items-center">
                                    <span>كلمة المرور الجديدة</span>
                                    <button
                                        type="button"
                                        onClick={handleGenerateModalPassword}
                                        className="text-link-btn font-xs">
                                        <Sparkles size={13} />
                                        توليد كلمة مرور
                                    </button>
                                </div>
                                <div className="input-icon-wrapper">
                                    <input
                                        type={showModalNewPassword ? 'text' : 'password'}
                                        value={modalNewPassword}
                                        onChange={(e) => setModalNewPassword(e.target.value)}
                                        required
                                        placeholder="أدخل كلمة المرور الجديدة"
                                        className="form-input-themed input-with-end-padding"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowModalNewPassword(!showModalNewPassword)}
                                        className="input-action-btn"
                                        aria-label={showModalNewPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                                    >
                                        {showModalNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </label>

                            {pwdModalError && <div className="inline-message error">{pwdModalError}</div>}
                            {pwdModalSuccess && (
                                <div className="inline-message success flex items-center gap-1">
                                    <Check size={16} />
                                    {pwdModalSuccess}
                                </div>
                            )}

                            <div className="form-actions mt-2">
                                <button type="button" className="secondary-btn" onClick={() => setPwdModalUser(null)}>
                                    إلغاء
                                </button>
                                <button type="submit" className="primary-btn" disabled={pwdModalSaving}>
                                    {pwdModalSaving ? 'جاري الحفظ...' : 'تحديث كلمة المرور'}
                                </button>
                            </div>
                        </form>
                    </div>
                </AccessibleDialog>
            )}

            {/* Consistency Report Modal */}
            {consistencyModalOpen && (
                <AccessibleDialog
                    isOpen={true}
                    onClose={() => setConsistencyModalOpen(false)}
                    titleId="consistency-modal-title"
                    dialogClassName="modal-dialog modal-dialog-lg"
                >
                    <div className="modal-header">
                        <div className="modal-title-wrap">
                            <div className="modal-title-icon modal-icon-accent">
                                <ShieldCheck size={18} />
                            </div>
                            <div>
                                <h3 id="consistency-modal-title">تقرير مطابقة وتكامل الهويات الوظيفية</h3>
                                <span className="modal-subtitle">فحص تشخيصي للقراءة فقط — لا يتم تعديل أو حذف أي سجلات</span>
                            </div>
                        </div>
                        <button type="button" className="modal-close-btn" onClick={() => setConsistencyModalOpen(false)} aria-label="إغلاق النافذة">
                            <X size={18} />
                        </button>
                    </div>
                    <div className="modal-body modal-body-pad modal-scroll-body">
                        {consistencyLoading ? (
                            <div className="text-center p-5 text-muted">
                                جارٍ فحص ومطابقة جداول المصادقة والهويات...
                            </div>
                        ) : consistencyReport ? (
                            <div className="grid gap-3 font-sm">
                                <div className={`info-grid-box flex items-center gap-2 ${consistencyReport.has_issues ? 'status-warn-box' : 'status-ok-box'}`}>
                                    {consistencyReport.has_issues ? <ShieldAlert size={20} color="var(--warn)" /> : <CheckCircle2 size={20} color="var(--ok)" />}
                                    <div>
                                        <strong>{consistencyReport.has_issues ? 'تم رصد حالات تباين تتطلب مراجعة الإدارة' : 'كافة الهويات متطابقة ومنتظمة بالكامل'}</strong>
                                        <span className="block font-xs text-muted">
                                            تاريخ الفحص: {new Date(consistencyReport.generated_at).toLocaleString('ar-EG-u-nu-latn')}
                                        </span>
                                    </div>
                                </div>

                                <div className="info-grid-box">
                                    <strong>حسابات Auth بدون سجل app_users:</strong>
                                    <p className="mt-1 m-0 text-muted font-xs">
                                        {consistencyReport.missing_app_users.length === 0
                                            ? 'لا يوجد أي تباين (0)'
                                            : `${consistencyReport.missing_app_users.length} حساب: ${consistencyReport.missing_app_users.map(u => u.email).join(', ')}`}
                                    </p>
                                </div>

                                <div className="info-grid-box">
                                    <strong>سجلات app_users بدون حساب Auth:</strong>
                                    <p className="mt-1 m-0 text-muted font-xs">
                                        {consistencyReport.missing_auth_users.length === 0
                                            ? 'لا يوجد أي تباين (0)'
                                            : `${consistencyReport.missing_auth_users.length} سجل: ${consistencyReport.missing_auth_users.map(u => u.email).join(', ')}`}
                                    </p>
                                </div>

                                <div className="info-grid-box">
                                    <strong>طلبات تسجيل معتمدة بدون إرسال دعوة:</strong>
                                    <p className="mt-1 m-0 text-muted font-xs">
                                        {consistencyReport.approved_without_invitation.length === 0
                                            ? 'لا توجد طلبات معلقة بدون دعوة (0)'
                                            : `${consistencyReport.approved_without_invitation.length} طلب: ${consistencyReport.approved_without_invitation.map(r => r.email).join(', ')}`}
                                    </p>
                                </div>

                                <div className="info-grid-box">
                                    <strong>حسابات نشطة بدون اسم مستخدم:</strong>
                                    <p className="mt-1 m-0 text-muted font-xs">
                                        {consistencyReport.active_without_username.length === 0
                                            ? 'جميع الحسابات النشطة تمتلك أسماء مستخدمين صحيحة (0)'
                                            : `${consistencyReport.active_without_username.length} حساب`}
                                    </p>
                                </div>

                                <div className="info-grid-box">
                                    <strong>عناوين بريد إلكتروني مكررة:</strong>
                                    <p className="mt-1 m-0 text-muted font-xs">
                                        {consistencyReport.duplicate_emails.length === 0
                                            ? 'لا يوجد أي بريد إلكتروني مكرر (0)'
                                            : `${consistencyReport.duplicate_emails.length} مكرر`}
                                    </p>
                                </div>
                            </div>
                        ) : null}

                        <div className="form-actions mt-4">
                            <button type="button" className="secondary-btn" onClick={() => setConsistencyModalOpen(false)}>
                                إغلاق التقرير
                            </button>
                            <button type="button" className="primary-btn" onClick={handleOpenConsistencyReport} disabled={consistencyLoading}>
                                <RefreshCw size={14} className={consistencyLoading ? 'animate-spin' : ''} /> إعادة الفحص
                            </button>
                        </div>
                    </div>
                </AccessibleDialog>
            )}

            {/* Suspend Confirmation Modal */}
            {suspendingUser && (
                <AccessibleDialog
                    isOpen={true}
                    onClose={() => !isActionLoading && setSuspendingUser(null)}
                    titleId="suspend-user-modal-title"
                    role="alertdialog"
                    dialogClassName="modal-dialog modal-dialog-sm"
                >
                    <div className="modal-header">
                        <div className="modal-title-wrap">
                            <div className="modal-title-icon modal-icon-warning">
                                <UserX size={18} />
                            </div>
                            <div>
                                <h3 id="suspend-user-modal-title">تعليق حساب الموظف</h3>
                                <span className="modal-subtitle">المستخدم: {suspendingUser.username}</span>
                            </div>
                        </div>
                        <button type="button" className="modal-close-btn" onClick={() => !isActionLoading && setSuspendingUser(null)} aria-label="إغلاق النافذة">
                            <X size={18} />
                        </button>
                    </div>

                    <div className="modal-body modal-body-pad">
                        <p className="modal-lead-text">
                            هل أنت متأكد من رغبتك في إيقاف وتعليق حساب الموظف <strong>"{suspendingUser.displayName || suspendingUser.username}"</strong>؟
                        </p>
                        <p className="modal-help-text">
                            لن يتمكن الموظف من تسجيل الدخول إلى النظام أو إجراء أي عمليات حتى يتم رفع التعليق وإعادة تنشيطه من قِبل مدير النظام.
                        </p>

                        <div className="form-actions mt-4">
                            <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => setSuspendingUser(null)}
                                disabled={isActionLoading}
                            >
                                إلغاء
                            </button>
                            <button
                                type="button"
                                className="primary-btn btn-warning-action"
                                onClick={() => handleSetStatus(suspendingUser, 'suspended')}
                                disabled={isActionLoading}
                            >
                                {isActionLoading ? 'جارٍ التعليق...' : 'تأكيد إيقاف الحساب'}
                            </button>
                        </div>
                    </div>
                </AccessibleDialog>
            )}
        </section>
    )
}
