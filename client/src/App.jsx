import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import {
  Activity, Archive, Barcode, Boxes, Building2, Camera, ChartColumnBig, ChevronLeft,
  CircleDollarSign, Eye, FileImage, Filter, Gauge, Layers3, LogOut, Menu, PackagePlus,
  Pencil, Plus, RefreshCw, Search, Settings, ShieldCheck, SlidersHorizontal, Trash2,
  UserCog, Users, X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, imageUrl } from './api.js';

const AuthContext = createContext(null);
const roleLabels = {
  SUPER_ADMIN: 'المدير الرئيسي',
  ASSISTANT_ADMIN: 'مساعد المدير',
  FLOOR_MANAGER: 'مسؤول الطابق',
  CASHIER: 'الكاشير',
};

const actionLabels = {
  LOGIN_SUCCESS: 'تسجيل دخول', LOGIN_FAILED: 'محاولة دخول فاشلة', LOGOUT: 'تسجيل خروج',
  CREATE_USER: 'إضافة مستخدم', UPDATE_USER: 'تعديل مستخدم', DELETE_USER: 'حذف مستخدم',
  RESET_USER_PASSWORD: 'إعادة تعيين كلمة مرور',
  MOVE_FLOOR_MANAGER: 'نقل مسؤول طابق', CREATE_PRODUCT: 'إضافة موديل', UPDATE_PRODUCT: 'تعديل موديل',
  DELETE_PRODUCT: 'حذف موديل', CREATE_FLOOR: 'إضافة طابق', UPDATE_FLOOR: 'تعديل طابق', DELETE_FLOOR: 'حذف طابق',
  CREATE_SECTION: 'إضافة قسم', UPDATE_SECTION: 'تعديل قسم', DELETE_SECTION: 'حذف قسم',
  IMAGE_SEARCH: 'بحث بالصورة', ADD_PRODUCT_IMAGES: 'إضافة صور للموديل',
  DELETE_PRODUCT_IMAGE: 'حذف صورة من الموديل', UPDATE_OWN_CREDENTIALS: 'تغيير بيانات الدخول',
};

function useAuth() { return useContext(AuthContext); }

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api('/auth/me').then((data) => setUser(data.user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  const login = async (phone, password) => {
    const data = await api('/auth/login', { method: 'POST', body: { phone, password } });
    setUser(data.user);
  };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); };
  const refresh = async () => { const data = await api('/auth/me'); setUser(data.user); };
  return <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>{children}</AuthContext.Provider>;
}

function LoginPage() {
  const { login } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await login(phone, password); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-brand">
          <img src="/logo.jpg" alt="شعار مجمع النخيل" />
          <div><h1>مجمع النخيل للأزياء</h1><p>نظام إدارة الاستلامات والمخزن</p></div>
        </div>
        <form onSubmit={submit} className="form-stack">
          <label>رقم الهاتف<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" required /></label>
          <label>كلمة المرور<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required /></label>
          {error && <div className="error-box">{error}</div>}
          <button className="btn primary full" disabled={busy}>{busy ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول'}</button>
        </form>
        <div className="login-foot"><ShieldCheck size={18} /> حماية صلاحيات وتشفير كلمات المرور على الخادم</div>
      </section>
    </main>
  );
}

const navConfig = [
  { to: '/', label: 'الرئيسية', icon: Gauge, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER'] },
  { to: '/search', label: 'البحث', icon: Search, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER','CASHIER'] },
  { to: '/products', label: 'المخزن', icon: Boxes, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER'] },
  { to: '/receive', label: 'إضافة موديل جديد', icon: PackagePlus, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER'] },
  { to: '/floors', label: 'الطوابق والأقسام', icon: Building2, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN'] },
  { to: '/users', label: 'المستخدمون', icon: Users, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN'] },
  { to: '/reports', label: 'التقارير', icon: ChartColumnBig, roles: ['SUPER_ADMIN','ASSISTANT_ADMIN'] },
  { to: '/settings', label: 'الإعدادات', icon: Settings, roles: ['SUPER_ADMIN'] },
];

function Shell({ children }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const items = navConfig.filter((item) => item.roles.includes(user.role));
  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <button className="sidebar-close" onClick={() => setOpen(false)}><X /></button>
        <div className="brand-mini"><img src="/logo.jpg" /><div><b>مجمع النخيل</b><span>للأزياء</span></div></div>
        <nav>{items.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} onClick={() => setOpen(false)} end={to === '/'}><Icon size={20}/><span>{label}</span></NavLink>)}</nav>
        <button className="logout-btn" onClick={logout}><LogOut size={20}/> تسجيل الخروج</button>
      </aside>
      <div className="shell-main">
        <header className="topbar">
          <button className="icon-btn menu-button" onClick={() => setOpen(true)}><Menu /></button>
          <div className="topbar-info">
            <h2>مجمع النخيل للأزياء</h2>
            <p className="topbar-role">{roleLabels[user.role]}{user.floorName ? ` • ${user.floorName}` : ''}</p>
            <p className="topbar-greeting">أهلاً بك <strong>{user.fullName}</strong></p>
          </div>
          <div className="topbar-logo"><img src="/al_nakheel_logo.jpg" alt="شعار مجمع النخيل"/></div>
        </header>
        <main className="content">{children}</main>
        <nav className="mobile-nav">
          {items.slice(0, 5).map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'}><Icon size={20}/><span>{label}</span></NavLink>)}
        </nav>
      </div>
    </div>
  );
}

function ProtectedApp() {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading-screen"><img src="/logo.jpg"/><span>جاري التحميل...</span></div>;
  if (!user) return <LoginPage />;
  return <Shell><Routes>
    <Route path="/" element={user.role === 'CASHIER' ? <Navigate to="/search" replace/> : <Dashboard/>} />
    <Route path="/search" element={<SearchPage/>} />
    <Route path="/products" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER']}><ProductsPage/></RoleRoute>} />
    <Route path="/receive" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER']}><ReceivePage/></RoleRoute>} />
    <Route path="/floors" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN']}><FloorsPage/></RoleRoute>} />
    <Route path="/users" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN']}><UsersPage/></RoleRoute>} />
    <Route path="/reports" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN']}><ReportsPage/></RoleRoute>} />
    <Route path="/activity" element={<RoleRoute roles={['SUPER_ADMIN','ASSISTANT_ADMIN']}><ActivityPage/></RoleRoute>} />
    <Route path="/settings" element={<RoleRoute roles={['SUPER_ADMIN']}><SettingsPage/></RoleRoute>} />
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes></Shell>;
}

function RoleRoute({ roles, children }) {
  const { user } = useAuth();
  return roles.includes(user.role) ? children : <Navigate to="/search" replace/>;
}

function PageHead({ title, description, action }) {
  return <div className="page-head"><div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function StatCard({ icon: Icon, label, value, suffix }) {
  return <div className="stat-card"><div className="stat-icon"><Icon/></div><div><span>{label}</span><strong>{value}{suffix || ''}</strong></div></div>;
}

function Modal({ title, children, onClose }) {
  return <div className="modal-backdrop"><div className="modal"><div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose}><X/></button></div>{children}</div></div>;
}

// ==================== DASHBOARD ====================

function Dashboard() {
  const [data, setData] = useState(null);
  useEffect(() => { api('/dashboard').then(setData).catch(() => {}); }, []);
  return <>
    <PageHead title="لوحة التحكم" description="نظرة سريعة على المخزن والاستلامات اليوم"/>
    <div className="stats-grid">
      <StatCard icon={Archive} label="عدد الموديلات" value={data?.products ?? '—'} />
      <StatCard icon={Layers3} label="إجمالي القطع" value={data?.totalQuantity ?? '—'} />
      <StatCard icon={PackagePlus} label="إضافات اليوم" value={data?.todayReceipts ?? '—'} />
    </div>
    <div className="dashboard-grid">
      <section className="panel hero-panel"><div><span className="eyebrow">بحث ذكي</span><h2>اعثر على الموديل بالصورة أو الاسم</h2><p>ارفع صورة من الاستديو لمقارنتها بنموذج CLIP، أو ابحث بالاسم أو الباركود.</p><NavLink className="btn primary" to="/search"><Search size={19}/> فتح البحث</NavLink></div><img src="/logo.jpg"/></section>
      <section className="panel"><h3>ملاحظات الصلاحيات</h3><ul className="clean-list"><li>مسؤول الطابق يضيف داخل طابقه فقط.</li><li>بعد حفظ موديل مسؤول الطابق لا يمكنه تعديله أو حذفه.</li><li>الكاشير يرى الصورة والاسم والباركود والسعر فقط.</li></ul></section>
    </div>
  </>;
}

// ==================== SEARCH PAGE ====================

function getSimilarityLabel(similarity) {
  if (similarity >= 95) return { label: 'مطابقة عالية', cls: 'sim-high' };
  if (similarity >= 85) return { label: 'تشابه محتمل', cls: 'sim-medium' };
  return { label: `${similarity}%`, cls: 'sim-low' };
}

function SearchPage() {
  const [term, setTerm] = useState('');
  const [products, setProducts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('text'); // 'text' | 'image'
  const [imageNoMatch, setImageNoMatch] = useState(false);
  const imageRef = useRef();

  const searchText = async (value = term) => {
    setBusy(true); setMode('text'); setImageNoMatch(false);
    try {
      const data = await api(`/products?search=${encodeURIComponent(value)}&scope=search&limit=100`);
      setProducts(data.products);
    } finally { setBusy(false); }
  };

  const searchImage = async (file) => {
    if (!file) return;
    const form = new FormData();
    form.append('image', file);
    setBusy(true); setMode('image'); setImageNoMatch(false);
    try {
      const data = await api('/search/image', { method: 'POST', body: form });
      setProducts(data.matches);
      if (data.matches.length === 0) setImageNoMatch(true);
    } catch (e) {
      alert(e.message);
    } finally { setBusy(false); }
  };

  useEffect(() => { searchText(''); }, []);

  return <>
    <PageHead title="البحث عن الموديلات" description="بحث بالاسم أو الباركود أو التشابه الذكي بالصورة"/>
    <section className="panel search-panel">
      <div className="search-row">
        <div className="search-input">
          <Search/>
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && searchText()}
            placeholder="اكتب اسم الموديل أو الباركود"
          />
        </div>
        <button className="btn primary" onClick={() => searchText()}><Search size={18}/> بحث</button>
      </div>
      <div className="search-actions">
        <button className="btn secondary" onClick={() => imageRef.current.click()}>
          <FileImage size={18}/> البحث بصورة (CLIP)
        </button>
        <input ref={imageRef} hidden type="file" accept="image/*" onChange={(e) => searchImage(e.target.files[0])}/>
      </div>
    </section>

    {busy && <LoadingBlock/>}

    {!busy && mode === 'image' && imageNoMatch && (
      <div className="empty-image-search">
        <FileImage size={48}/>
        <h3>لم يتم العثور على موديل مطابق.</h3>
        <p>لم تصل نسبة التشابه إلى 85%. حاول بصورة أوضح أو من زاوية مختلفة.</p>
      </div>
    )}

    {!busy && !imageNoMatch && (
      <div className="product-grid">
        {products.map((p) => (
          <ProductCard key={`${p.id}-${p.similarity ?? ''}`} product={p} showSimilarity={mode === 'image'}/>
        ))}
      </div>
    )}

    {!busy && !imageNoMatch && products.length === 0 && mode === 'text' && (
      <Empty icon={Search} text="لا توجد نتائج مطابقة."/>
    )}
  </>;
}

// ==================== PRODUCT CARD ====================

function ProductCard({ product, showSimilarity, onEdit, onDelete }) {
  const full = product.quantity !== undefined && product.floorName !== undefined;
  const simInfo = showSimilarity && product.similarity != null ? getSimilarityLabel(product.similarity) : null;

  return <article className="product-card">
    <div className="product-image">
      <img src={imageUrl(product.primaryImageId)} alt={product.modelName}/>
      {simInfo && <span className={`similarity ${simInfo.cls}`}>{simInfo.label}</span>}
    </div>
    <div className="product-info">
      <h3>{product.modelName}</h3>
      <div className="barcode-line"><Barcode size={16}/>{product.barcode}</div>
      <strong className="price">{formatMoney(product.price)}</strong>
      {full && (
        <div className="product-meta">
          <span>{product.floorName}</span>
          <span>{product.sectionName}</span>
          <span>{product.quantity != null ? `العدد: ${product.quantity}` : 'لم يتم تعيين العدد'}</span>
          {product.color && <span>اللون: {product.color}</span>}
          {product.size && <span>القياس: {product.size}</span>}
        </div>
      )}
      {(onEdit || onDelete) && (
        <div className="card-actions">
          {onEdit && <button className="btn small secondary" onClick={() => onEdit(product)}><Pencil size={16}/> تعديل</button>}
          {onDelete && <button className="btn small danger" onClick={() => onDelete(product)}><Trash2 size={16}/> حذف</button>}
        </div>
      )}
    </div>
  </article>;
}

// ==================== EDIT PRODUCT MODAL ====================

function EditProductModal({ product, onClose, onSaved }) {
  const [floors, setFloors] = useState([]);
  const [sections, setSections] = useState([]);
  const [busy, setBusy] = useState(false);
  const [imageIds, setImageIds] = useState(product.imageIds || []);
  const [newImages, setNewImages] = useState([]);
  const [form, setForm] = useState({
    barcode: product.barcode,
    modelName: product.modelName,
    floorId: product.floorId,
    sectionId: product.sectionId,
    quantity: product.quantity != null ? product.quantity : '',
    price: product.price,
    displayDate: String(product.displayDate || '').slice(0, 10),
    color: product.color || '',
    size: product.size || '',
    notes: product.notes || '',
  });

  useEffect(() => { api('/floors').then((d) => setFloors(d.floors)); }, []);
  useEffect(() => {
    if (form.floorId) api(`/sections?floorId=${form.floorId}`).then((d) => setSections(d.sections));
  }, [form.floorId]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const addProductImages = async () => {
    if (!newImages.length) return;
    const body = new FormData();
    newImages.forEach((file) => body.append('images', file));
    try {
      const data = await api(`/products/${product.id}/images`, { method: 'POST', body });
      setImageIds(data.imageIds); setNewImages([]); onSaved();
    } catch (err) { alert(err.message); }
  };

  const deleteProductImage = async (id) => {
    if (!confirm('حذف هذه الصورة؟')) return;
    try {
      await api(`/products/${product.id}/images/${id}`, { method: 'DELETE' });
      setImageIds((ids) => ids.filter((x) => x !== id)); onSaved();
    } catch (err) { alert(err.message); }
  };

  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const payload = {
        ...form,
        quantity: form.quantity === '' ? null : Number(form.quantity),
        displayDate: form.displayDate || null,
      };
      await api(`/products/${product.id}`, { method: 'PATCH', body: payload });
      onSaved(); onClose();
    } catch (err) { alert(err.message); } finally { setBusy(false); }
  };

  return <Modal title={`تعديل ${product.modelName}`} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <div className="edit-images">
        <span>صور الموديل</span>
        <div>{imageIds.map((id) => <figure key={id}><img src={imageUrl(id)} alt="صورة"/><button type="button" onClick={() => deleteProductImage(id)}><Trash2 size={15}/></button></figure>)}</div>
        <label className="mini-upload">
          <input type="file" accept="image/*" multiple onChange={(e) => setNewImages([...e.target.files])}/>
          <Camera size={17}/> اختيار صور إضافية
        </label>
        {newImages.length > 0 && <button type="button" className="btn small secondary" onClick={addProductImages}>رفع {newImages.length} صورة</button>}
      </div>
      <label>باركود الشركة<input value={form.barcode} onChange={(e) => set('barcode', e.target.value)} required/></label>
      <label>اسم الموديل<input value={form.modelName} onChange={(e) => set('modelName', e.target.value)} required/></label>
      <label>الطابق
        <select value={form.floorId} onChange={(e) => set('floorId', e.target.value)} required>
          {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label>القسم
        <select value={form.sectionId} onChange={(e) => set('sectionId', e.target.value)} required>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>العدد (اتركه فارغاً إذا غير محدد)
        <input type="number" min="0" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} placeholder="غير محدد"/>
      </label>
      <label>السعر<input type="number" min="0" value={form.price} onChange={(e) => set('price', e.target.value)} required/></label>
      <label>تاريخ العرض (اختياري)<input type="date" value={form.displayDate} onChange={(e) => set('displayDate', e.target.value)}/></label>
      <label>اللون<input value={form.color} onChange={(e) => set('color', e.target.value)}/></label>
      <label>القياس<input value={form.size} onChange={(e) => set('size', e.target.value)}/></label>
      <label>ملاحظات<textarea rows="3" value={form.notes} onChange={(e) => set('notes', e.target.value)}/></label>
      <button className="btn primary full" disabled={busy}>{busy ? 'جاري الحفظ...' : 'حفظ التعديلات'}</button>
    </form>
  </Modal>;
}

// ==================== PRODUCTS PAGE (INVENTORY) ====================

function ProductsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [term, setTerm] = useState('');
  const [editing, setEditing] = useState(null);
  const [showFilters, setShowFilters] = useState(false);
  const [floors, setFloors] = useState([]);
  const [allSections, setAllSections] = useState([]);
  const [filters, setFilters] = useState({
    floorId: '', sectionId: '', minPrice: '', maxPrice: '',
    fromDate: '', toDate: '', hasColor: '', hasSize: '', hasQuantity: '',
  });

  useEffect(() => {
    Promise.all([api('/floors'), api('/sections')]).then(([f, s]) => {
      setFloors(f.floors); setAllSections(s.sections);
    });
  }, []);

  const filteredSections = useMemo(() =>
    filters.floorId ? allSections.filter((s) => s.floorId === Number(filters.floorId)) : allSections,
  [filters.floorId, allSections]);

  const buildQuery = (extra = {}) => {
    const params = new URLSearchParams();
    if (term) params.set('search', term);
    Object.entries({ ...filters, ...extra }).forEach(([k, v]) => { if (v !== '') params.set(k, v); });
    params.set('limit', '200');
    return params.toString();
  };

  const load = () => api(`/products?${buildQuery()}`).then((d) => setProducts(d.products));

  useEffect(() => { load(); }, []);

  const remove = async (p) => {
    if (!confirm(`حذف "${p.modelName}"؟`)) return;
    try { await api(`/products/${p.id}`, { method: 'DELETE' }); load(); } catch (e) { alert(e.message); }
  };

  const clearFilters = () => {
    setFilters({ floorId: '', sectionId: '', minPrice: '', maxPrice: '', fromDate: '', toDate: '', hasColor: '', hasSize: '', hasQuantity: '' });
    setTerm('');
    setTimeout(() => api(`/products?limit=200`).then((d) => setProducts(d.products)), 0);
  };

  const setF = (k, v) => setFilters((f) => ({ ...f, [k]: v, ...(k === 'floorId' ? { sectionId: '' } : {}) }));

  const canManage = ['SUPER_ADMIN', 'ASSISTANT_ADMIN'].includes(user.role);
  const activeFiltersCount = Object.values(filters).filter((v) => v !== '').length;

  return <>
    <PageHead
      title="المخزن"
      description="جميع الموديلات والكميات المسجلة"
      action={<button className="btn primary" onClick={() => navigate('/receive')}><Plus size={18}/> إضافة موديل جديد</button>}
    />

    {/* Search + filter toggle */}
    <div className="panel inline-filter">
      <div className="search-input"><Search/><input value={term} onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="بحث بالاسم أو الباركود"/></div>
      <button className="btn secondary" onClick={load}><RefreshCw size={16}/> تحديث</button>
      <button className={`btn ${showFilters ? 'primary' : 'secondary'}`} onClick={() => setShowFilters((v) => !v)}>
        <SlidersHorizontal size={16}/>
        فلاتر {activeFiltersCount > 0 && <span className="filter-badge">{activeFiltersCount}</span>}
      </button>
    </div>

    {/* Filters panel */}
    {showFilters && (
      <div className="panel filters-panel">
        <div className="filters-grid">
          <label>الطابق
            <select value={filters.floorId} onChange={(e) => setF('floorId', e.target.value)}>
              <option value="">الكل</option>
              {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label>القسم
            <select value={filters.sectionId} onChange={(e) => setF('sectionId', e.target.value)}>
              <option value="">الكل</option>
              {filteredSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>السعر من<input type="number" min="0" value={filters.minPrice} onChange={(e) => setF('minPrice', e.target.value)} placeholder="0"/></label>
          <label>السعر إلى<input type="number" min="0" value={filters.maxPrice} onChange={(e) => setF('maxPrice', e.target.value)} placeholder="∞"/></label>
          <label>تاريخ العرض من<input type="date" value={filters.fromDate} onChange={(e) => setF('fromDate', e.target.value)}/></label>
          <label>تاريخ العرض إلى<input type="date" value={filters.toDate} onChange={(e) => setF('toDate', e.target.value)}/></label>
          <label>العدد
            <select value={filters.hasQuantity} onChange={(e) => setF('hasQuantity', e.target.value)}>
              <option value="">الكل</option>
              <option value="true">متوفر (أكثر من صفر)</option>
              <option value="false">غير متوفر أو غير محدد</option>
            </select>
          </label>
          <label>اللون
            <select value={filters.hasColor} onChange={(e) => setF('hasColor', e.target.value)}>
              <option value="">الكل</option>
              <option value="true">يحتوي على لون</option>
              <option value="false">بدون لون</option>
            </select>
          </label>
          <label>القياس
            <select value={filters.hasSize} onChange={(e) => setF('hasSize', e.target.value)}>
              <option value="">الكل</option>
              <option value="true">يحتوي على قياس</option>
              <option value="false">بدون قياس</option>
            </select>
          </label>
        </div>
        <div className="filter-actions">
          <button className="btn primary" onClick={load}><Filter size={16}/> تطبيق الفلاتر</button>
          <button className="btn secondary" onClick={clearFilters}>مسح الكل</button>
        </div>
      </div>
    )}

    <div className="product-grid">
      {products.map((p) => <ProductCard key={p.id} product={p} onEdit={canManage ? setEditing : null} onDelete={canManage ? remove : null}/>)}
    </div>
    {products.length === 0 && <Empty icon={Boxes} text="لا توجد موديلات مطابقة للفلاتر المحددة."/>}
    {editing && <EditProductModal product={editing} onClose={() => setEditing(null)} onSaved={load}/>}
  </>;
}

// ==================== RECEIVE / ADD MODEL PAGE ====================

function ReceivePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [floors, setFloors] = useState([]);
  const [sections, setSections] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    barcode: '', modelName: '',
    floorId: user.floorId || '', sectionId: '',
    quantity: '', price: '',
    displayDate: '', color: '', size: '', notes: '',
  });
  const [images, setImages] = useState([]);

  useEffect(() => { api('/floors').then((d) => setFloors(d.floors)); }, []);
  useEffect(() => {
    if (!form.floorId) { setSections([]); return; }
    api(`/sections?floorId=${form.floorId}`).then((d) => setSections(d.sections.filter((s) => s.isActive)));
  }, [form.floorId]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!images.length) return alert('أضف صورة واحدة على الأقل.');
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => { if (v !== '') body.append(k, v); });
    images.forEach((img) => body.append('images', img));
    setBusy(true);
    try {
      await api('/products', { method: 'POST', body });
      alert('تم حفظ الموديل بنجاح.');
      navigate('/products');
    } catch (err) { alert(err.message); } finally { setBusy(false); }
  };

  return <>
    <PageHead
      title="إضافة موديل جديد"
      description={user.role === 'FLOOR_MANAGER' ? `سيتم ربط الموديل تلقائياً بـ ${user.floorName}` : 'أدخل بيانات الموديل والصور'}
    />
    <form className="panel form-grid" onSubmit={submit}>
      {/* Images */}
      <label className="wide image-upload">
        <span>الصورة الرئيسية والصور الإضافية (حتى 6 صور) *</span>
        <div className="upload-box">
          <Camera/>
          <b>اضغط لاختيار الصور</b>
          <small>JPG أو PNG أو WEBP — حد أقصى 5MB للصورة</small>
          <input type="file" multiple accept="image/*" onChange={(e) => setImages([...e.target.files])}/>
        </div>
        {images.length > 0 && <div className="selected-files">{images.map((i) => <span key={i.name}>{i.name}</span>)}</div>}
      </label>

      <label>اسم الموديل *<input value={form.modelName} onChange={(e) => set('modelName', e.target.value)} required/></label>
      <label>باركود الشركة *<input value={form.barcode} onChange={(e) => set('barcode', e.target.value)} required/></label>

      <label>الطابق *
        <select value={form.floorId} onChange={(e) => set('floorId', e.target.value)} disabled={user.role === 'FLOOR_MANAGER'} required>
          <option value="">اختر الطابق</option>
          {floors.filter((f) => f.isActive).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <label>القسم *
        <select value={form.sectionId} onChange={(e) => set('sectionId', e.target.value)} required>
          <option value="">اختر القسم</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>

      <label>العدد (اختياري — اتركه فارغاً إذا غير محدد)
        <input type="number" min="0" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} placeholder="لم يتم تعيين العدد"/>
      </label>
      <label>السعر *<input type="number" min="0" step="250" value={form.price} onChange={(e) => set('price', e.target.value)} required/></label>

      <label>تاريخ العرض (اختياري)<input
        type={form.displayDate ? 'date' : 'text'}
        value={form.displayDate}
        onFocus={(e) => { e.target.type = 'date'; }}
        onBlur={(e) => { if (!e.target.value) e.target.type = 'text'; }}
        onChange={(e) => set('displayDate', e.target.value)}
      /></label>
      <label>اللون (اختياري)<input value={form.color} onChange={(e) => set('color', e.target.value)}/></label>
      <label>القياس (اختياري)<input value={form.size} onChange={(e) => set('size', e.target.value)}/></label>
      <label className="wide">ملاحظات<textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows="3"/></label>

      <div className="wide form-actions">
        <button className="btn primary" disabled={busy}>
          <PackagePlus size={19}/>{busy ? 'جاري الحفظ...' : 'حفظ الموديل'}
        </button>
      </div>
    </form>
  </>;
}

// ==================== FLOORS PAGE ====================

function FloorsPage() {
  const [floors, setFloors] = useState([]);
  const [sections, setSections] = useState([]);
  const [floorName, setFloorName] = useState('');
  const [editFloor, setEditFloor] = useState(null);
  const [editSection, setEditSection] = useState(null);

  const load = () => Promise.all([api('/floors'), api('/sections')]).then(([f, s]) => {
    setFloors(f.floors); setSections(s.sections);
  });
  useEffect(() => { load(); }, []);

  const addFloor = async () => {
    if (!floorName.trim()) return;
    try { await api('/floors', { method: 'POST', body: { name: floorName } }); setFloorName(''); load(); }
    catch (e) { alert(e.message); }
  };

  const addSection = async (floorId) => {
    const name = prompt('اسم القسم الجديد');
    if (!name) return;
    try { await api('/sections', { method: 'POST', body: { floorId, name } }); load(); }
    catch (e) { alert(e.message); }
  };

  const deleteFloor = async (floor) => {
    if (!confirm(`هل أنت متأكد من حذف الطابق "${floor.name}"؟\nلا يمكن الحذف إذا كان يحتوي على موديلات.`)) return;
    try { await api(`/floors/${floor.id}`, { method: 'DELETE' }); load(); }
    catch (e) { alert(e.message); }
  };

  const deleteSection = async (section) => {
    if (!confirm(`هل أنت متأكد من حذف القسم "${section.name}"؟\nلا يمكن الحذف إذا كان يحتوي على موديلات.`)) return;
    try { await api(`/sections/${section.id}`, { method: 'DELETE' }); load(); }
    catch (e) { alert(e.message); }
  };

  const saveFloor = async (e) => {
    e.preventDefault();
    try {
      await api(`/floors/${editFloor.id}`, { method: 'PATCH', body: { name: editFloor.name, displayOrder: Number(editFloor.displayOrder) || 0 } });
      setEditFloor(null); load();
    } catch (e) { alert(e.message); }
  };

  const saveSection = async (e) => {
    e.preventDefault();
    try {
      await api(`/sections/${editSection.id}`, { method: 'PATCH', body: { name: editSection.name, displayOrder: Number(editSection.displayOrder) || 0 } });
      setEditSection(null); load();
    } catch (e) { alert(e.message); }
  };

  return <>
    <PageHead title="الطوابق والأقسام" description="إضافة الطوابق والأقسام وتعديلها وترتيبها"/>
    <section className="panel add-line">
      <input value={floorName} onChange={(e) => setFloorName(e.target.value)} placeholder="اسم الطابق الجديد"/>
      <button className="btn primary" onClick={addFloor}><Plus size={18}/> إضافة طابق</button>
    </section>

    <div className="floor-grid">
      {floors.map((floor) => (
        <section className="panel floor-card" key={floor.id}>
          <div className="floor-title">
            <div><Building2/><h3>{floor.name}</h3></div>
            <div className="floor-title-actions">
              <span className="chip-count">{floor.productsCount} موديل</span>
              <button className="icon-btn" onClick={() => setEditFloor({ id: floor.id, name: floor.name, displayOrder: floor.displayOrder ?? 0 })} title="تعديل"><Pencil size={16}/></button>
              <button className="icon-btn danger-icon" onClick={() => deleteFloor(floor)} title="حذف"><Trash2 size={16}/></button>
            </div>
          </div>

          <div className="chips">
            {sections.filter((s) => s.floorId === floor.id).map((s) => (
              <span key={s.id} className="chip-with-actions">
                <span>{s.name}</span>
                <button className="chip-btn" onClick={() => setEditSection({ id: s.id, name: s.name, displayOrder: s.displayOrder ?? 0 })} title="تعديل"><Pencil size={12}/></button>
                <button className="chip-btn danger" onClick={() => deleteSection(s)} title="حذف"><Trash2 size={12}/></button>
              </span>
            ))}
          </div>
          <button className="btn secondary full" onClick={() => addSection(floor.id)}><Plus size={17}/> إضافة قسم</button>
        </section>
      ))}
    </div>

    {/* Edit Floor Modal */}
    {editFloor && (
      <Modal title="تعديل الطابق" onClose={() => setEditFloor(null)}>
        <form className="form-stack" onSubmit={saveFloor}>
          <label>اسم الطابق<input value={editFloor.name} onChange={(e) => setEditFloor((f) => ({ ...f, name: e.target.value }))} required/></label>
          <label>ترتيب العرض (رقم أصغر = يظهر أولاً)<input type="number" value={editFloor.displayOrder} onChange={(e) => setEditFloor((f) => ({ ...f, displayOrder: e.target.value }))}/></label>
          <button className="btn primary full">حفظ التعديلات</button>
        </form>
      </Modal>
    )}

    {/* Edit Section Modal */}
    {editSection && (
      <Modal title="تعديل القسم" onClose={() => setEditSection(null)}>
        <form className="form-stack" onSubmit={saveSection}>
          <label>اسم القسم<input value={editSection.name} onChange={(e) => setEditSection((s) => ({ ...s, name: e.target.value }))} required/></label>
          <label>ترتيب العرض (رقم أصغر = يظهر أولاً)<input type="number" value={editSection.displayOrder} onChange={(e) => setEditSection((s) => ({ ...s, displayOrder: e.target.value }))}/></label>
          <button className="btn primary full">حفظ التعديلات</button>
        </form>
      </Modal>
    )}
  </>;
}

// ==================== USERS PAGE ====================

function UsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [floors, setFloors] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ fullName: '', phone: '', password: '', role: 'FLOOR_MANAGER', floorId: '' });
  const [editForm, setEditForm] = useState({ fullName: '', phone: '', role: 'FLOOR_MANAGER', floorId: '', isActive: true });
  const [moveTarget, setMoveTarget] = useState(null);
  const [moveFloorId, setMoveFloorId] = useState('');
  const [resetTarget, setResetTarget] = useState(null);
  const [resetNewPwd, setResetNewPwd] = useState('');

  const load = () => Promise.all([api('/users'), api('/floors')]).then(([u, f]) => { setUsers(u.users); setFloors(f.floors); });
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/users', { method: 'POST', body: form });
      alert(`تمت الإضافة. كلمة المرور المؤقتة: ${data.oneTimePassword}\nتظهر مرة واحدة فقط.`);
      setShowAdd(false);
      setForm({ fullName: '', phone: '', password: '', role: 'FLOOR_MANAGER', floorId: '' });
      load();
    } catch (err) { alert(err.message); }
  };

  const openReset = (u) => { setResetTarget(u); setResetNewPwd(''); };
  const saveReset = async (e) => {
    e.preventDefault();
    try {
      await api(`/users/${resetTarget.id}/reset-password`, { method: 'POST', body: { password: resetNewPwd } });
      alert('تم تغيير كلمة المرور بنجاح.');
      setResetTarget(null);
      load();
    } catch (e) { alert(e.message); }
  };

  const openMove = (u) => { setMoveTarget(u); setMoveFloorId(String(u.floorId || '')); };
  const saveMove = async (e) => {
    e.preventDefault();
    try { await api(`/users/${moveTarget.id}/floor`, { method: 'PATCH', body: { floorId: moveFloorId } }); setMoveTarget(null); load(); }
    catch (e) { alert(e.message); }
  };

  const openEdit = (u) => {
    setEditing(u);
    setEditForm({ fullName: u.fullName, phone: u.phone, role: u.role, floorId: u.floorId || '', isActive: u.isActive });
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    try { await api(`/users/${editing.id}`, { method: 'PATCH', body: editForm }); setEditing(null); load(); }
    catch (err) { alert(err.message); }
  };

  const deleteUser = async (u) => {
    if (!confirm(`هل أنت متأكد من حذف المستخدم "${u.fullName}"؟\nهذا الإجراء لا يمكن التراجع عنه.`)) return;
    try { await api(`/users/${u.id}`, { method: 'DELETE' }); load(); }
    catch (e) { alert(e.message); }
  };

  const canDelete = user.role === 'SUPER_ADMIN';
  const canEditFull = user.role === 'SUPER_ADMIN';

  return <>
    <PageHead title="المستخدمون" description="المسؤولون والكاشير وتوزيع مسؤولي الطوابق"
      action={<button className="btn primary" onClick={() => setShowAdd(true)}><Plus size={18}/> إضافة مستخدم</button>}/>
    <div className="notice"><ShieldCheck/> {user.role === 'SUPER_ADMIN' ? 'المدير الرئيسي يستطيع رؤية كلمات مرور جميع المستخدمين وإعادة تعيينها.' : 'كلمات المرور مخفية. فقط المدير الرئيسي يستطيع عرضها وإعادة تعيينها.'}</div>

    <div className="users-grid">
      {users.map((u) => (
        <article className="user-card" key={u.id}>
          <div className="user-top">
            <div className="user-logo-avatar"><img src="/al_nakheel_logo.jpg" alt="شعار"/></div>
            <div><h3>{u.fullName}</h3><span>{u.roleLabel}</span></div>
            <i className={u.isActive ? 'online' : 'offline'}></i>
          </div>
          <dl>
            <div><dt>رقم الهاتف</dt><dd>{u.phone}</dd></div>
            <div><dt>الطابق</dt><dd>{u.floorName || 'غير مرتبط'}</dd></div>
            <div><dt>كلمة المرور</dt><dd>{user.role === 'SUPER_ADMIN' ? (u.passwordPlain || '••••••••') : <><span>••••••••</span> <ShieldCheck size={15}/></>}</dd></div>
          </dl>
          {u.role === 'FLOOR_MANAGER' && (
            <button className="btn small secondary full" onClick={() => openMove(u)}><RefreshCw size={16}/> نقل إلى طابق آخر</button>
          )}
          {canEditFull && u.role !== 'SUPER_ADMIN' && (
            <button className="btn small ghost full" onClick={() => openEdit(u)}><Pencil size={16}/> تعديل بيانات المستخدم</button>
          )}
          {user.role !== 'CASHIER' && u.role !== 'SUPER_ADMIN' && (
            <button className="btn small ghost full" onClick={() => openReset(u)}><ShieldCheck size={16}/> إعادة تعيين كلمة المرور</button>
          )}
          {canDelete && u.role !== 'SUPER_ADMIN' && (
            <button className="btn small danger full" onClick={() => deleteUser(u)}><Trash2 size={16}/> حذف المستخدم</button>
          )}
        </article>
      ))}
    </div>

    {showAdd && (
      <Modal title="إضافة مستخدم جديد" onClose={() => setShowAdd(false)}>
        <form className="form-stack" onSubmit={create}>
          <label>الاسم الكامل<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required/></label>
          <label>رقم الهاتف<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required/></label>
          <label>كلمة مرور مؤقتة<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength="8" required/></label>
          <label>الدور
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {user.role === 'SUPER_ADMIN' && <option value="ASSISTANT_ADMIN">مساعد مدير</option>}
              <option value="FLOOR_MANAGER">مسؤول طابق</option>
              <option value="CASHIER">كاشير</option>
            </select>
          </label>
          {form.role === 'FLOOR_MANAGER' && (
            <label>الطابق
              <select value={form.floorId} onChange={(e) => setForm({ ...form, floorId: e.target.value })} required>
                <option value="">اختر الطابق</option>
                {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          )}
          <button className="btn primary full">حفظ المستخدم</button>
        </form>
      </Modal>
    )}

    {editing && (
      <Modal title={`تعديل ${editing.fullName}`} onClose={() => setEditing(null)}>
        <form className="form-stack" onSubmit={saveEdit}>
          <label>الاسم الكامل<input value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} required/></label>
          <label>رقم الهاتف<input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} required/></label>
          <label>الدور
            <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}>
              <option value="ASSISTANT_ADMIN">مساعد مدير</option>
              <option value="FLOOR_MANAGER">مسؤول طابق</option>
              <option value="CASHIER">كاشير</option>
            </select>
          </label>
          {editForm.role === 'FLOOR_MANAGER' && (
            <label>الطابق
              <select value={editForm.floorId} onChange={(e) => setEditForm({ ...editForm, floorId: e.target.value })} required>
                <option value="">اختر الطابق</option>
                {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          )}
          <label className="toggle-label">
            <input type="checkbox" checked={editForm.isActive} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}/> الحساب فعال
          </label>
          <button className="btn primary full">حفظ التعديلات</button>
        </form>
      </Modal>
    )}

    {moveTarget && (
      <Modal title={`نقل ${moveTarget.fullName} إلى طابق آخر`} onClose={() => setMoveTarget(null)}>
        <form className="form-stack" onSubmit={saveMove}>
          <label>اختر الطابق الجديد
            <select value={moveFloorId} onChange={(e) => setMoveFloorId(e.target.value)} required>
              <option value="">-- اختر الطابق --</option>
              {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <button className="btn primary full" disabled={!moveFloorId}>حفظ</button>
        </form>
      </Modal>
    )}

    {resetTarget && (
      <Modal title={`إعادة تعيين كلمة مرور ${resetTarget.fullName}`} onClose={() => setResetTarget(null)}>
        <form className="form-stack" onSubmit={saveReset}>
          <label>كلمة المرور الجديدة
            <input
              type="password"
              value={resetNewPwd}
              onChange={(e) => setResetNewPwd(e.target.value)}
              minLength="8"
              placeholder="أدخل كلمة المرور الجديدة"
              required
            />
          </label>
          <button className="btn primary full">حفظ كلمة المرور</button>
        </form>
      </Modal>
    )}
  </>;
}

// ==================== REPORTS PAGE ====================

function ReportsPage() {
  const today = new Date(); const first = new Date(); first.setDate(today.getDate() - 29);
  const [from, setFrom] = useState(first.toISOString().slice(0, 10));
  const [to, setTo] = useState(today.toISOString().slice(0, 10));
  const [data, setData] = useState(null);
  const load = () => api(`/reports?from=${from}&to=${to}`).then(setData).catch((e) => alert(e.message));
  useEffect(() => { load(); }, []);
  const preset = (days) => {
    const end = new Date(); const start = new Date(); start.setDate(end.getDate() - days + 1);
    setFrom(start.toISOString().slice(0, 10)); setTo(end.toISOString().slice(0, 10));
    setTimeout(() => api(`/reports?from=${start.toISOString().slice(0, 10)}&to=${end.toISOString().slice(0, 10)}`).then(setData), 0);
  };
  return <>
    <PageHead title="التقارير" description="تقارير يومية وأسبوعية وشهرية ومخصصة"/>
    <section className="panel report-filter">
      <div className="preset-row">
        <button onClick={() => preset(1)}>اليوم</button>
        <button onClick={() => preset(7)}>أسبوع</button>
        <button onClick={() => preset(30)}>شهر</button>
      </div>
      <label>من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)}/></label>
      <label>إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)}/></label>
      <button className="btn primary" onClick={load}>عرض التقرير</button>
    </section>
    <div className="stats-grid">
      <StatCard icon={Building2} label="الطوابق المضافة" value={data?.summary.floorsAdded ?? '—'}/>
      <StatCard icon={Layers3} label="الأقسام المضافة" value={data?.summary.sectionsAdded ?? '—'}/>
      <StatCard icon={PackagePlus} label="الموديلات المضافة" value={data?.summary.productsAdded ?? '—'}/>
    </div>
    <div className="report-grid">
      <section className="panel chart-panel">
        <h3>الاستلامات حسب الطابق</h3>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data?.byFloor || []}>
            <CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis/><Tooltip/>
            <Bar dataKey="quantity" name="القطع" fill="#0b5d3b" radius={[8,8,0,0]}/>
          </BarChart>
        </ResponsiveContainer>
      </section>
      <section className="panel">
        <h3>نشاط المستخدمين</h3>
        <div className="rank-list">
          {data?.users.map((u, i) => <div key={u.full_name}><b>{i + 1}</b><span>{u.full_name}</span><strong>{u.actions} عملية</strong></div>)}
        </div>
      </section>
    </div>
  </>;
}

// ==================== ACTIVITY PAGE ====================

function ActivityPage() {
  const [logs, setLogs] = useState([]);
  useEffect(() => { api('/audit?limit=200').then((d) => setLogs(d.logs)); }, []);
  return <>
    <PageHead title="سجل النشاط" description="سجل كامل لكل عملية مهمة داخل النظام"/>
    <section className="panel table-wrap">
      <table>
        <thead><tr><th>المستخدم</th><th>العملية</th><th>النوع</th><th>التاريخ</th><th>IP</th></tr></thead>
        <tbody>
          {logs.map((l) => <tr key={l.id}>
            <td>{l.fullName}</td>
            <td>{actionLabels[l.action] || l.action}</td>
            <td>{l.entityType}</td>
            <td>{formatDateTime(l.createdAt)}</td>
            <td>{l.ipAddress || '—'}</td>
          </tr>)}
        </tbody>
      </table>
    </section>
  </>;
}

// ==================== SETTINGS PAGE ====================

function SettingsPage() {
  const { user, refresh } = useAuth();
  const [form, setForm] = useState({ fullName: user.fullName, phone: user.phone, newPassword: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { fullName: form.fullName, phone: form.phone };
      if (form.newPassword) body.newPassword = form.newPassword;
      await api('/settings/me', { method: 'PATCH', body });
      await refresh();
      alert('تم تحديث البيانات بنجاح.');
      setForm((f) => ({ ...f, newPassword: '' }));
    } catch (err) { alert(err.message); } finally { setBusy(false); }
  };
  return <>
    <PageHead title="الإعدادات" description="تعديل الاسم ورقم الهاتف وكلمة المرور"/>
    <form className="panel settings-form" onSubmit={submit}>
      <div className="settings-logo"><img src="/logo.jpg"/><div><h3>{user.fullName}</h3><span>المدير الرئيسي</span></div></div>
      <label>الاسم الكامل<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required/></label>
      <label>رقم الهاتف<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required/></label>
      <label>كلمة المرور الجديدة (اتركها فارغة إذا لا تريد تغييرها)<input type="password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} minLength="8"/></label>
      <button className="btn primary" disabled={busy}><Settings size={18}/>{busy ? 'جاري الحفظ...' : 'حفظ التغييرات'}</button>
    </form>
  </>;
}

// ==================== HELPERS ====================

function LoadingBlock() {
  return <div className="loading-block"><RefreshCw className="spin"/><span>جاري تحميل البيانات...</span></div>;
}

function Empty({ icon: Icon, text }) {
  return <div className="empty"><Icon/><h3>{text}</h3></div>;
}

function formatMoney(value) {
  return `${Number(value || 0).toLocaleString('ar-IQ')} د.ع`;
}

function formatDateTime(value) {
  return new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function App() {
  return <AuthProvider><ProtectedApp/></AuthProvider>;
}
