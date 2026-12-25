import React, { useState, useEffect } from 'react';
import { Save, AlertCircle, Loader2, ArrowLeft, Image as ImageIcon, Eye, Edit3, ShoppingBag, X, Plus, ExternalLink, Video, AlertTriangle } from 'lucide-react';
import { parseVideoUrl } from '../../lib/videoEmbed';
import { normalizeCategories } from '../../lib/categorySlug';
import { marked } from 'marked';
import { triggerToast } from './CmsToaster';
import { githubApi } from '../../lib/adminApi';
import { yamlEscape } from '../../lib/yamlEscape';
import { renderShortcodes } from '../../lib/shortcodes';

interface PostEditorProps {
    filePath: string | null; // null = novo post
}

export default function PostEditor({ filePath }: PostEditorProps) {
    const isEditing = !!filePath;
    const [loading, setLoading] = useState(isEditing);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [authors, setAuthors] = useState<any[]>([]);
    const [dynamicCategories, setDynamicCategories] = useState<string[]>([]);
    const [allProducts, setAllProducts] = useState<any[]>([]);
    const [fileSha, setFileSha] = useState('');
    const [isPreview, setIsPreview] = useState(false);
    const [pendingUploads, setPendingUploads] = useState<Record<string, File>>({});
    const [QuillEditor, setQuillEditor] = useState<any>(null);
    const quillRef = React.useRef<any>(null);

    const insertImageInEditor = (file: File) => {
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = reader.result as string;
            const editor = quillRef.current?.getEditor?.();
            if (!editor) return;
            const range = editor.getSelection(true);
            editor.insertEmbed(range?.index ?? editor.getLength(), 'image', dataUrl, 'user');
            editor.setSelection((range?.index ?? 0) + 1, 0);
        };
        reader.readAsDataURL(file);
    };

    const handleImageButton = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = () => {
            const f = input.files?.[0];
            if (f) insertImageInEditor(f);
        };
        input.click();
    };

    // ===== Inserção de shortcodes no editor =====
    const [showInsertModal, setShowInsertModal] = useState(false);
    const [insertMode, setInsertMode] = useState<'produto' | 'comparativo' | 'video'>('produto');
    const [compareSelection, setCompareSelection] = useState<string[]>([]);
    const [videoShortcodeUrl, setVideoShortcodeUrl] = useState('');

    const insertTextInEditor = (text: string) => {
        const editor = quillRef.current?.getEditor?.();
        if (!editor) return;
        const range = editor.getSelection(true);
        const idx = range?.index ?? editor.getLength();
        // Insere em parágrafo próprio pra ficar isolado
        editor.insertText(idx, `\n${text}\n`, 'user');
        editor.setSelection(idx + text.length + 2, 0);
    };

    const insertProductShortcode = (slug: string) => {
        insertTextInEditor(`[[produto:${slug}]]`);
        setShowInsertModal(false);
    };

    const insertComparatorShortcode = () => {
        if (compareSelection.length < 2) {
            triggerToast('Selecione pelo menos 2 produtos pra comparação.', 'error');
            return;
        }
        insertTextInEditor(`[[comparador:${compareSelection.join(',')}]]`);
        setCompareSelection([]);
        setShowInsertModal(false);
    };

    const insertVideoShortcode = () => {
        const url = videoShortcodeUrl.trim();
        if (!url) return;
        if (parseVideoUrl(url).provider === 'unknown') {
            triggerToast('URL não reconhecida. Use YouTube, Vimeo, Loom, Wistia ou mp4 direto.', 'error');
            return;
        }
        insertTextInEditor(`[[video:${url}]]`);
        setVideoShortcodeUrl('');
        setShowInsertModal(false);
    };

    const openInsertModal = () => {
        // Default tab: produto se houver produtos, senão video direto
        setInsertMode(allProducts.length > 0 ? 'produto' : 'video');
        setCompareSelection([]);
        setVideoShortcodeUrl('');
        setShowInsertModal(true);
    };
    const closeInsertModal = () => {
        setShowInsertModal(false);
        setCompareSelection([]);
        setVideoShortcodeUrl('');
    };


    const quillModules = React.useMemo(() => ({
        toolbar: {
            container: [
                [{ header: [1, 2, 3, false] }],
                ['bold', 'italic', 'underline', 'strike'],
                [{ list: 'ordered' }, { list: 'bullet' }],
                ['blockquote', 'code-block'],
                ['link', 'image'],
                [{ align: [] }],
                ['clean'],
            ],
            handlers: {
                image: handleImageButton,
            },
        },
        clipboard: { matchVisual: false },
    }), []);

    const quillFormats = ['header', 'bold', 'italic', 'underline', 'strike', 'list', 'bullet', 'blockquote', 'code-block', 'link', 'image', 'align'];

    const formatDateForInput = (dateStr: string) => {
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
            return d.toISOString().split('T')[0];
        } catch { return new Date().toISOString().split('T')[0]; }
    };

    // Guardamos o ISO completo original para preservar horario quando aluno edita post sem mudar a data
    const [originalPubDateISO, setOriginalPubDateISO] = useState<string>('');

    const [post, setPost] = useState({
        title: '', slug: '', description: '', pubDate: new Date().toISOString().split('T')[0],
        updatedDate: '', heroImage: '', category: '', author: '', draft: false, content: '',
        // ===== Afiliado fields =====
        productSlug: '',
        comparedProductSlugs: [] as string[],
        featuredProductSlugs: [] as string[],
        affiliate: true,
        // ===== Video fields =====
        videoUrl: '',
        videoPosition: 'after-hero' as 'hero' | 'after-hero' | 'inline',
    });

    // Load Quill dynamically
    useEffect(() => {
        import('react-quill-new').then(mod => setQuillEditor(() => mod.default));
        import('react-quill-new/dist/quill.snow.css' as any);
    }, []);

    // Recebe o rascunho gerado pela IA uma única vez e o converte para HTML do editor.
    useEffect(() => {
        try {
            const stored = sessionStorage.getItem('clickbanker_ai_draft');
            if (!stored) return;
            sessionStorage.removeItem('clickbanker_ai_draft');
            const draft = JSON.parse(stored);
            if (!draft || typeof draft.title !== 'string' || typeof draft.content !== 'string') return;
            Promise.resolve(marked.parse(draft.content)).then((html) => {
                setPost(current => ({
                    ...current,
                    title: draft.title,
                    slug: typeof draft.slug === 'string' ? draft.slug : '',
                    author: typeof draft.author === 'string' ? draft.author : '',
                    category: typeof draft.category === 'string' ? draft.category : '',
                    content: String(html),
                    draft: true,
                    description: current.description || draft.title,
                }));
            });
        } catch {
            setError('Não foi possível carregar o rascunho gerado pela IA.');
        }
    }, []);

    useEffect(() => {
        const loadData = async () => {
            try {
                const [authRes, catRes, prodRes] = await Promise.allSettled([
                    githubApi('read', 'src/data/authors.json'),
                    githubApi('read', 'src/data/categories.json'),
                    githubApi('read', 'src/data/products.json'),
                ]);
                if (authRes.status === 'fulfilled') { const p = JSON.parse(authRes.value?.content || "{}"); if (Array.isArray(p)) setAuthors(p); }
                if (catRes.status === 'fulfilled') { const p = JSON.parse(catRes.value?.content || "[]"); setDynamicCategories(normalizeCategories(p).map((c) => c.name)); }
                if (prodRes.status === 'fulfilled') { const p = JSON.parse(prodRes.value?.content || "[]"); if (Array.isArray(p)) setAllProducts(p.filter((x: any) => x.active !== false)); }

                if (isEditing && filePath) {
                    const fileData = await githubApi('read', filePath);
                    setFileSha(fileData.sha);
                    const text = fileData.content;
                    const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
                    if (match) {
                        const fm = match[1];
                        const body = match[2].trim();
                        const extract = (key: string) => { const m = fm.match(new RegExp(`^${key}:\\s*(?:"([^"]*)"|'([^']*)'|(.*))$`, 'm')); return m ? (m[1] || m[2] || m[3] || '').trim() : ''; };
                        // Extrai listas YAML estilo "- item\n  - item"
                        const extractList = (key: string): string[] => {
                            const re = new RegExp(`^${key}:\\s*\\n((?:\\s+-\\s+.*\\n?)+)`, 'm');
                            const m = fm.match(re);
                            if (!m) {
                                // tenta formato inline "[a, b, c]"
                                const inline = fm.match(new RegExp(`^${key}:\\s*\\[([^\\]]+)\\]`, 'm'));
                                if (inline) return inline[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
                                return [];
                            }
                            return m[1].split('\n')
                                .map(line => line.trim())
                                .filter(line => line.startsWith('-'))
                                .map(line => line.replace(/^-\s*/, '').replace(/^["']|["']$/g, '').trim())
                                .filter(Boolean);
                        };
                        const isHtml = /^\s*<[a-z][\s\S]*>/i.test(body);
                        const parsedHtml = isHtml ? body : await marked.parse(body);
                        const rawPubDate = extract('pubDate');
                        if (rawPubDate) setOriginalPubDateISO(rawPubDate);
                        const rawUpdated = extract('updatedDate');
                        const rawAffiliate = extract('affiliate');
                        setPost({
                            title: extract('title'),
                            slug: filePath.split('/').pop()?.replace('.md', '') || '',
                            description: extract('description'),
                            pubDate: rawPubDate ? formatDateForInput(rawPubDate) : new Date().toISOString().split('T')[0],
                            updatedDate: rawUpdated ? formatDateForInput(rawUpdated) : '',
                            heroImage: extract('heroImage'),
                            category: extract('category') || 'Geral',
                            author: extract('author'),
                            draft: extract('draft') === 'true',
                            content: parsedHtml,
                            productSlug: extract('productSlug'),
                            comparedProductSlugs: extractList('comparedProductSlugs'),
                            featuredProductSlugs: extractList('featuredProductSlugs'),
                            affiliate: rawAffiliate === '' ? true : (rawAffiliate !== 'false'),
                            videoUrl: extract('videoUrl'),
                            videoPosition: (() => {
                                const v = extract('videoPosition');
                                return v === 'hero' || v === 'inline' ? v : 'after-hero';
                            })(),
                        });
                    } else {
                        setPost(p => ({ ...p, content: String(marked.parse(text)), slug: filePath.split('/').pop()?.replace('.md', '') || '' }));
                    }
                }
            } catch (err: any) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        };
        loadData();
    }, [filePath, isEditing]);

    const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)+/g, "");

    const handleTitleChange = (val: string) => {
        setPost(p => ({ ...p, title: val, slug: isEditing ? p.slug : slugify(val) }));
    };

    const fileToBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(',')[1]);
        reader.onerror = error => reject(error);
        reader.readAsDataURL(file);
    });

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>, uiKey: string) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setPendingUploads(prev => ({ ...prev, [uiKey]: file }));
        if (uiKey === 'heroImage') setPost(p => ({ ...p, heroImage: URL.createObjectURL(file) }));
        e.target.value = '';
    };

    const extractAndUploadInlineImages = async (html: string) => {
        const imgRegex = /<img[^>]+src="data:image\/([^;]+);base64,([^"]+)"[^>]*>/g;
        let modifiedHtml = html;
        const matches = [...html.matchAll(imgRegex)];
        for (const m of matches) {
            const ext = m[1]; const base64Content = m[2];
            const ghPath = `public/uploads/${Date.now()}-${Math.random().toString(36).substring(7)}.${ext}`;
            await githubApi('write', ghPath, { content: base64Content, isBase64: true, message: `Upload imagem inline ${ghPath}` });
            modifiedHtml = modifiedHtml.replace(`data:image/${ext};base64,${base64Content}`, ghPath.replace('public', ''));
        }
        return modifiedHtml;
    };

    const handleSave = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!post.title || !post.slug) { setError('Título e Slug (URL) são obrigatórios.'); return; }
        setSaving(true); setError('');
        triggerToast('Processando e salvando artigo...', 'progress', 20);
        try {
            let finalHeroImage = post.heroImage;
            if (pendingUploads['heroImage']) {
                const fileObj = pendingUploads['heroImage'];
                const base64Content = await fileToBase64(fileObj);
                const fileExt = fileObj.name.split('.').pop() || 'jpg';
                const ghPath = `public/uploads/${Date.now()}-blog-cover.${fileExt}`;
                await githubApi('write', ghPath, { content: base64Content, isBase64: true, message: `Upload capa blog ${ghPath}` });
                finalHeroImage = ghPath.replace('public', '');
            }
            const cleanedContent = post.content.replace(/&nbsp;/g, ' ').replace(/\u00A0/g, ' ');
            const finalHtmlContent = await extractAndUploadInlineImages(cleanedContent);
            // Preserva ISO original se aluno nao mudou a data; caso contrario usa data + horario atual (garante ordenacao por minuto)
            let finalPubDate = post.pubDate;
            if (originalPubDateISO && originalPubDateISO.split('T')[0] === post.pubDate) {
                finalPubDate = originalPubDateISO;
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(post.pubDate)) {
                finalPubDate = `${post.pubDate}T${new Date().toISOString().slice(11, 19)}.000Z`;
            }
            // Constrói frontmatter dinâmico — só inclui campos preenchidos pra manter posts limpos
            const fmLines: string[] = [
                `title: "${yamlEscape(post.title)}"`,
                `description: "${yamlEscape(post.description)}"`,
                `pubDate: "${finalPubDate}"`,
            ];
            if (post.updatedDate) fmLines.push(`updatedDate: "${post.updatedDate}"`);
            fmLines.push(`heroImage: "${yamlEscape(finalHeroImage)}"`);
            fmLines.push(`category: "${yamlEscape(post.category)}"`);
            fmLines.push(`author: "${yamlEscape(post.author)}"`);
            fmLines.push(`draft: ${post.draft}`);

            // Afiliado fields
            if (post.productSlug) fmLines.push(`productSlug: "${post.productSlug}"`);
            if (post.comparedProductSlugs.length > 0) {
                fmLines.push('comparedProductSlugs:');
                post.comparedProductSlugs.forEach(s => fmLines.push(`  - ${s}`));
            }
            if (post.featuredProductSlugs.length > 0) {
                fmLines.push('featuredProductSlugs:');
                post.featuredProductSlugs.forEach(s => fmLines.push(`  - ${s}`));
            }
            // Sempre escreve affiliate (default true; usuário pode desligar)
            fmLines.push(`affiliate: ${post.affiliate}`);

            // Video fields (só escreve se URL preenchida)
            if (post.videoUrl?.trim()) {
                fmLines.push(`videoUrl: "${yamlEscape(post.videoUrl.trim())}"`);
                fmLines.push(`videoPosition: "${post.videoPosition || 'after-hero'}"`);
            }

            const markdown = `---\n${fmLines.join('\n')}\n---\n${finalHtmlContent}`;
            const targetPath = `src/content/blog/${post.slug}.md`;
            const res = await githubApi('write', targetPath, { content: markdown, sha: fileSha || undefined, message: `CMS: ${isEditing ? 'Edição' : 'Criação'} do artigo ${post.slug}` });
            if (res.sha) setFileSha(res.sha);
            setPendingUploads({});
            triggerToast('Artigo salvo com sucesso!', 'success', 100);
            if (!isEditing) setTimeout(() => { window.location.href = '/admin/posts'; }, 1500);
        } catch (err: any) {
            setError(err.message); triggerToast(`Erro: ${err.message}`, 'error');
        } finally { setSaving(false); }
    };

    if (loading) return (
        <div className="flex flex-col items-center justify-center p-20 text-ink-faint bg-white rounded-3xl border border-border">
            <Loader2 className="w-8 h-8 animate-spin mb-4 text-primary" />
            <p className="font-medium animate-pulse">Carregando editor...</p>
        </div>
    );

    const inputClass = "w-full bg-white border border-border rounded-xl px-4 py-3 text-sm font-medium text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all shadow-sm";
    const labelClass = "block text-sm font-bold text-ink-muted uppercase tracking-wider mb-2 ml-1";

    return (
        <div className="max-w-[1400px] pb-32">
            {/* Fixed header bar */}
            <div className="flex items-center justify-between bg-white p-4 px-6 rounded-2xl border border-border shadow-sm mb-6">
                <div className="flex items-center gap-3">
                    <a href="/admin/posts" className="text-ink-faint hover:text-primary transition-colors p-1.5 rounded-lg hover:bg-primary-soft"><ArrowLeft className="w-5 h-5" /></a>
                    <div>
                        <h2 className="text-lg font-bold text-ink">{isEditing ? 'Editar Artigo' : 'Novo Artigo'}</h2>
                        {post.slug && <p className="text-xs font-mono text-ink-faint">/blog/{post.slug}</p>}
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    {isEditing && post.slug && !post.draft && (
                        <a
                            href={`/${post.slug}`}
                            target="_blank"
                            rel="noopener"
                            title="Ver post no site"
                            className="flex items-center gap-1.5 px-3 py-2 bg-primary-soft hover:bg-primary-soft text-primary rounded-lg text-sm font-medium transition-colors"
                        >
                            <ExternalLink className="w-4 h-4" />
                            Ver no site
                        </a>
                    )}
                    <button type="button" onClick={() => setIsPreview(!isPreview)} className="flex items-center gap-1.5 px-3 py-2 bg-elev hover:bg-border text-ink-muted rounded-lg text-sm font-medium transition-colors">
                        {isPreview ? <Edit3 className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        {isPreview ? 'Editor' : 'Preview'}
                    </button>
                    <button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary disabled:opacity-50 text-white px-5 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-all shadow-sm shadow-primary/20">
                        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                        {saving ? 'Salvando...' : <><Save className="w-4 h-4" /> {isEditing ? 'Salvar' : post.draft ? 'Salvar rascunho' : 'Publicar'}</>}
                    </button>
                </div>
            </div>

            {error && <div className="p-4 bg-red-50 text-red-700 border-l-4 border-red-500 text-sm font-medium mb-6 rounded-r-xl flex gap-2"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}

            <div className="flex gap-6 items-start">
                {/* Main Editor Area */}
                <div className="flex-1 min-w-0 max-w-full space-y-6">
                    {/* Title */}
                    <div className="bg-white p-6 rounded-2xl border border-border shadow-sm">
                        <label className={labelClass}>Título do Artigo *</label>
                        <input type="text" value={post.title} onChange={e => handleTitleChange(e.target.value)} className={inputClass} placeholder="Título do artigo..." />
                        <div className="mt-3">
                            <label className={labelClass}>Slug (URL) *</label>
                            <input type="text" value={post.slug} onChange={e => setPost(p => ({ ...p, slug: slugify(e.target.value) }))} className={`${inputClass} font-mono text-xs`} placeholder="url-do-artigo" />
                        </div>
                        <div className="mt-3">
                            <label className={labelClass}>Descrição / Meta Description</label>
                            <textarea rows={2} value={post.description} onChange={e => setPost(p => ({ ...p, description: e.target.value }))} className={`${inputClass} resize-none`} placeholder="Breve descrição do artigo..." />
                        </div>
                    </div>

                    {/* Content Editor — editor + FAB sticky lateral */}
                    <div className="bg-white p-6 rounded-2xl border border-border shadow-sm">
                        <label className={labelClass}>Conteúdo do Artigo</label>

                        <div className="flex gap-3 items-start">
                            {/* Editor / Preview */}
                            <div className="flex-1 min-w-0">
                                {isPreview ? (
                                    <div
                                        className="admin-preview prose prose-slate max-w-none border border-border rounded-xl p-6 min-h-[400px] overflow-x-auto"
                                        dangerouslySetInnerHTML={{ __html: renderShortcodes(post.content, allProducts) }}
                                    />
                                ) : QuillEditor ? (
                                    <div className="rounded-lg">
                                        <QuillEditor
                                            ref={quillRef}
                                            theme="snow"
                                            value={post.content}
                                            onChange={(val: string) => setPost(p => ({ ...p, content: val }))}
                                            modules={quillModules}
                                            formats={quillFormats}
                                            style={{ minHeight: '400px' }}
                                        />
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-center p-12 text-ink-faint"><Loader2 className="w-6 h-6 animate-spin mr-2" />Carregando editor...</div>
                                )}
                            </div>

                            {/* FAB sticky — vídeo sempre, produto/comparativa se houver produtos */}
                            {!isPreview && (
                                <div className="shrink-0 sticky top-4 self-start z-20">
                                    <button
                                        type="button"
                                        onClick={openInsertModal}
                                        title="Inserir vídeo, produto ou tabela comparativa"
                                        className="group relative w-12 h-12 rounded-full bg-primary hover:bg-primary text-white flex items-center justify-center transition-all shadow-lg hover:shadow-xl hover:scale-105"
                                    >
                                        <Plus className="w-5 h-5" />
                                        <span className="absolute right-full mr-2 px-2.5 py-1 bg-ink text-white text-[11px] font-bold rounded whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity">
                                            inserir
                                        </span>
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Hint sobre shortcodes */}
                        {!isPreview && (
                            <p className="mt-3 text-[11px] text-ink-faint leading-relaxed">
                                💡 Use o botão flutuante <span className="inline-flex items-center justify-center w-4 h-4 bg-primary text-white rounded-full mx-0.5"><Plus className="w-2.5 h-2.5" /></span> ao lado pra inserir vídeo{allProducts.length > 0 ? ', produto ou tabela comparativa' : ''}.
                            </p>
                        )}
                    </div>

                    {/* ===== Modal único: Inserir com toggle produto/comparativa ===== */}
                    {showInsertModal && (
                        <div
                            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 backdrop-blur-sm"
                            onClick={closeInsertModal}
                        >
                            <div
                                className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden"
                                onClick={(e) => e.stopPropagation()}
                            >
                                {/* Header com toggle */}
                                <header className="border-b border-elev">
                                    <div className="flex items-center justify-between p-4 px-5">
                                        <span className="text-sm font-bold text-ink uppercase tracking-wider">
                                            Inserir no artigo
                                        </span>
                                        <button type="button" onClick={closeInsertModal} className="w-7 h-7 bg-elev hover:bg-border text-ink-muted rounded-full flex items-center justify-center">
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                    {/* Toggle */}
                                    <div className="px-5 pb-4">
                                        <div className="inline-flex p-1 bg-elev rounded-xl">
                                            {allProducts.length > 0 && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setInsertMode('produto'); setCompareSelection([]); }}
                                                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${insertMode === 'produto' ? 'bg-white text-primary shadow-sm border border-border' : 'text-ink-muted hover:text-ink-muted'}`}
                                                    >
                                                        <ShoppingBag className="w-3.5 h-3.5" />
                                                        Produto
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setInsertMode('comparativo')}
                                                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${insertMode === 'comparativo' ? 'bg-white text-ink shadow-sm border border-border' : 'text-ink-muted hover:text-ink-muted'}`}
                                                    >
                                                        <Plus className="w-3.5 h-3.5" />
                                                        Comparativa {compareSelection.length > 0 && `(${compareSelection.length})`}
                                                    </button>
                                                </>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => setInsertMode('video')}
                                                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${insertMode === 'video' ? 'bg-white text-rose-600 shadow-sm border border-border' : 'text-ink-muted hover:text-ink-muted'}`}
                                            >
                                                <Video className="w-3.5 h-3.5" />
                                                Vídeo
                                            </button>
                                        </div>
                                    </div>
                                </header>

                                {/* Body — lista filtra por modo */}
                                {insertMode === 'video' ? (
                                    <div className="p-5 space-y-4">
                                        <div>
                                            <label className="block text-[10px] font-bold text-ink-muted uppercase tracking-wider mb-2">URL do vídeo</label>
                                            <input
                                                type="text"
                                                value={videoShortcodeUrl}
                                                onChange={e => setVideoShortcodeUrl(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); insertVideoShortcode(); } }}
                                                placeholder="https://youtube.com/watch?v=… ou https://vimeo.com/…"
                                                className="w-full bg-elev border border-border rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-500/20"
                                                autoFocus
                                            />
                                            {videoShortcodeUrl.trim() && (() => {
                                                const info = parseVideoUrl(videoShortcodeUrl);
                                                if (info.provider === 'unknown') return (
                                                    <p className="text-[11px] text-primary mt-2 flex items-center gap-1.5">
                                                        <AlertTriangle className="w-3 h-3 shrink-0" /> URL não reconhecida
                                                    </p>
                                                );
                                                return (
                                                    <p className="text-[11px] text-emerald-700 mt-2">
                                                        ✓ {info.provider}{info.id ? ` · ${info.id}` : ''}
                                                    </p>
                                                );
                                            })()}
                                            <p className="text-[10px] text-ink-faint mt-2 leading-relaxed">
                                                Suporta YouTube, Vimeo, Loom, Wistia, Twitch e mp4 self-hosted. Será inserido como <code className="bg-elev px-1 rounded">[[video:URL]]</code> no parágrafo atual.
                                            </p>
                                        </div>
                                        <footer className="pt-4 border-t border-elev flex justify-end gap-2">
                                            <button type="button" onClick={closeInsertModal} className="px-3 py-1.5 text-xs font-bold text-ink-muted hover:bg-border rounded-lg">
                                                Cancelar
                                            </button>
                                            <button
                                                type="button"
                                                onClick={insertVideoShortcode}
                                                disabled={!videoShortcodeUrl.trim() || parseVideoUrl(videoShortcodeUrl).provider === 'unknown'}
                                                className="px-4 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:bg-rule disabled:cursor-not-allowed text-white rounded-lg flex items-center gap-1.5"
                                            >
                                                <Video className="w-3 h-3" />
                                                Inserir vídeo
                                            </button>
                                        </footer>
                                    </div>
                                ) : insertMode === 'produto' ? (
                                    <ul className="flex-1 overflow-y-auto divide-y divide-elev">
                                        {allProducts.map((p: any) => (
                                            <li key={p.slug}>
                                                <button
                                                    type="button"
                                                    onClick={() => insertProductShortcode(p.slug)}
                                                    className="w-full text-left px-5 py-3 hover:bg-primary-soft transition-colors"
                                                >
                                                    <p className="text-sm font-bold text-ink">{p.name}</p>
                                                    <p className="text-[10px] text-ink-faint font-mono mt-0.5">{p.slug} · {p.category}</p>
                                                    {p.blurb && <p className="text-xs text-ink-muted mt-1 line-clamp-1">{p.blurb}</p>}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <>
                                        <div className="px-5 py-2 bg-elev border-b border-border text-[11px] text-ink-muted">
                                            Marque <strong>2 ou mais</strong> produtos pra incluir na tabela
                                        </div>
                                        <ul className="flex-1 overflow-y-auto divide-y divide-elev">
                                            {allProducts.map((p: any) => (
                                                <li key={p.slug}>
                                                    <label className="w-full flex items-center gap-3 px-5 py-3 hover:bg-elev cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={compareSelection.includes(p.slug)}
                                                            onChange={e => {
                                                                if (e.target.checked) setCompareSelection([...compareSelection, p.slug]);
                                                                else setCompareSelection(compareSelection.filter(s => s !== p.slug));
                                                            }}
                                                            className="rounded border-rule text-primary focus:ring-primary shrink-0"
                                                        />
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-sm font-bold text-ink">{p.name}</p>
                                                            <p className="text-[10px] text-ink-faint font-mono mt-0.5">{p.slug} · {p.category}</p>
                                                        </div>
                                                    </label>
                                                </li>
                                            ))}
                                        </ul>
                                        <footer className="px-5 py-3 border-t border-border bg-elev flex justify-end gap-2">
                                            <button type="button" onClick={closeInsertModal} className="px-3 py-1.5 text-xs font-bold text-ink-muted hover:bg-border rounded-lg">
                                                Cancelar
                                            </button>
                                            <button
                                                type="button"
                                                onClick={insertComparatorShortcode}
                                                disabled={compareSelection.length < 2}
                                                className="px-4 py-1.5 text-xs font-bold bg-ink hover:bg-primary disabled:bg-rule disabled:cursor-not-allowed text-white rounded-lg"
                                            >
                                                Inserir tabela
                                            </button>
                                        </footer>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Sidebar */}
                <div className="w-72 shrink-0 space-y-4 sticky top-4 self-start">
                    {/* Publish Settings */}
                    <div className="bg-white p-5 rounded-2xl border border-border shadow-sm">
                        <h3 className="font-bold text-ink-muted text-sm border-b border-elev pb-3 mb-4">Publicação</h3>
                        <div className="space-y-4">
                            <div>
                                <label className={labelClass}>Status</label>
                                <label className="flex items-center gap-3 cursor-pointer p-3 bg-elev rounded-xl hover:bg-primary-soft transition-colors">
                                    <input type="checkbox" checked={post.draft} onChange={e => setPost(p => ({ ...p, draft: e.target.checked }))} className="rounded border-rule text-primary focus:ring-primary" />
                                    <span className="text-sm font-medium text-ink-muted">Salvar como rascunho</span>
                                </label>
                            </div>
                            <div>
                                <label className={labelClass}>Data de Publicação</label>
                                <input type="date" value={post.pubDate} onChange={e => setPost(p => ({ ...p, pubDate: e.target.value }))} className={inputClass} />
                            </div>
                        </div>
                    </div>

                    {/* Category & Author */}
                    <div className="bg-white p-5 rounded-2xl border border-border shadow-sm">
                        <h3 className="font-bold text-ink-muted text-sm border-b border-elev pb-3 mb-4">Metadados</h3>
                        <div className="space-y-4">
                            <div>
                                <label className={labelClass}>Categoria</label>
                                {dynamicCategories.length > 0 ? (
                                    <select value={post.category} onChange={e => setPost(p => ({ ...p, category: e.target.value }))} className={inputClass}>
                                        <option value="">Selecionar categoria...</option>
                                        {dynamicCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                                    </select>
                                ) : (
                                    <input type="text" value={post.category} onChange={e => setPost(p => ({ ...p, category: e.target.value }))} className={inputClass} placeholder="Ex: Tecnologia" />
                                )}
                            </div>
                            <div>
                                <label className={labelClass}>Autor</label>
                                {authors.length > 0 ? (
                                    <select value={post.author} onChange={e => setPost(p => ({ ...p, author: e.target.value }))} className={inputClass}>
                                        <option value="">Selecionar autor...</option>
                                        {authors.map(a => <option key={a.id || a.name} value={a.id || a.name}>{a.name}</option>)}
                                    </select>
                                ) : (
                                    <input type="text" value={post.author} onChange={e => setPost(p => ({ ...p, author: e.target.value }))} className={inputClass} placeholder="Nome do autor" />
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Hero Image */}
                    <div className="bg-white p-5 rounded-2xl border border-border shadow-sm">
                        <h3 className="font-bold text-ink-muted text-sm border-b border-elev pb-3 mb-4">Imagem de Capa</h3>
                        <label className="group relative border-2 border-dashed border-border hover:border-primary bg-elev hover:bg-primary-soft rounded-xl flex flex-col items-center justify-center cursor-pointer transition-all text-center overflow-hidden" style={{ minHeight: '120px' }}>
                            <input type="file" accept="image/*" className="hidden" onChange={e => handleFileSelect(e, 'heroImage')} />
                            {post.heroImage ? (
                                <>
                                    <img src={post.heroImage} alt="Capa" className="absolute inset-0 w-full h-full object-cover group-hover:opacity-60 transition-opacity" />
                                    <div className="absolute inset-0 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-white/20">
                                        <ImageIcon className="w-8 h-8 text-ink" />
                                        <span className="text-xs font-bold text-ink mt-1">Trocar imagem</span>
                                    </div>
                                </>
                            ) : (
                                <div className="py-6 flex flex-col items-center text-ink-faint group-hover:text-primary transition-colors">
                                    <ImageIcon className="w-8 h-8 mb-2" />
                                    <span className="text-xs font-bold">Enviar imagem de capa</span>
                                </div>
                            )}
                        </label>
                        {pendingUploads['heroImage'] && <span className="text-[10px] text-primary font-bold block mt-2">Upload pendente — será enviado ao salvar</span>}
                    </div>

                    {/* Afiliado — Produtos */}
                    <div className="bg-white p-5 rounded-2xl border border-border shadow-sm">
                        <h3 className="font-bold text-ink-muted text-sm border-b border-elev pb-3 mb-4 flex items-center gap-2">
                            <ShoppingBag className="w-4 h-4 text-primary" />
                            Afiliado
                        </h3>

                        <div className="space-y-5">
                            {/* Produto principal (review hero) */}
                            <div>
                                <label className={labelClass}>Produto principal</label>
                                <select
                                    value={post.productSlug}
                                    onChange={e => setPost(p => ({ ...p, productSlug: e.target.value }))}
                                    className={inputClass}
                                >
                                    <option value="">— sem produto principal —</option>
                                    {allProducts.map((p: any) => (
                                        <option key={p.slug} value={p.slug}>{p.name}</option>
                                    ))}
                                </select>
                                <p className="text-[10px] text-ink-faint mt-1.5 leading-relaxed">
                                    Gera card hero no topo + schema.org Review (★ no Google).
                                </p>
                            </div>

                            {/* Recomendados (fim do post) */}
                            <div>
                                <label className={labelClass}>Recomendados no fim</label>
                                <ProductMultiSelect
                                    products={allProducts}
                                    selected={post.featuredProductSlugs}
                                    onChange={(slugs) => setPost(p => ({ ...p, featuredProductSlugs: slugs }))}
                                    placeholder="+ adicionar recomendação"
                                />
                                <p className="text-[10px] text-ink-faint mt-1.5 leading-relaxed">
                                    Cards inline dos produtos abaixo da tabela comparativa.
                                </p>
                            </div>

                            {/* Disclaimer toggle */}
                            <div>
                                <label className={labelClass}>Disclaimer afiliado</label>
                                <label className="flex items-center gap-3 cursor-pointer p-3 bg-elev rounded-xl hover:bg-primary-soft transition-colors">
                                    <input
                                        type="checkbox"
                                        checked={post.affiliate}
                                        onChange={e => setPost(p => ({ ...p, affiliate: e.target.checked }))}
                                        className="rounded border-rule text-primary focus:ring-primary"
                                    />
                                    <span className="text-sm font-medium text-ink-muted">Mostrar aviso de afiliado neste post</span>
                                </label>
                            </div>

                            {/* Updated date */}
                            <div>
                                <label className={labelClass}>Atualizado em</label>
                                <input
                                    type="date"
                                    value={post.updatedDate}
                                    onChange={e => setPost(p => ({ ...p, updatedDate: e.target.value }))}
                                    className={inputClass}
                                />
                                <p className="text-[10px] text-ink-faint mt-1.5 leading-relaxed">
                                    Mostra "atualizado em XX" no hero. Sinal positivo pra SEO.
                                </p>
                            </div>
                        </div>

                        {allProducts.length === 0 && (
                            <div className="mt-4 p-3 bg-primary-soft border border-primary-soft rounded-xl text-xs text-primary">
                                <strong>Sem produtos cadastrados.</strong> <a href="/admin/products" className="underline">Cadastrar produtos</a>
                            </div>
                        )}
                    </div>

                    {/* Video do post */}
                    <div className="bg-white p-5 rounded-2xl border border-border shadow-sm">
                        <h3 className="font-bold text-ink-muted text-sm border-b border-elev pb-3 mb-4 flex items-center gap-2">
                            <Video className="w-4 h-4 text-rose-500" />
                            Vídeo do artigo
                            <span className="text-[10px] font-mono text-ink-faint font-normal ml-auto">opcional</span>
                        </h3>
                        <div className="space-y-3">
                            <div>
                                <label className="block text-[10px] font-bold text-ink-muted uppercase tracking-wider mb-1.5">URL do vídeo</label>
                                <input
                                    type="text"
                                    value={post.videoUrl}
                                    onChange={e => setPost(p => ({ ...p, videoUrl: e.target.value }))}
                                    placeholder="https://youtube.com/watch?v=… ou https://vimeo.com/…"
                                    className="w-full bg-elev border border-border rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:border-rose-400"
                                />
                                {(() => {
                                    if (!post.videoUrl?.trim()) return (
                                        <p className="text-[10px] text-ink-faint mt-1.5">YouTube, Vimeo, Loom, Wistia, mp4 self-hosted.</p>
                                    );
                                    const info = parseVideoUrl(post.videoUrl);
                                    if (info.provider === 'unknown') return (
                                        <p className="text-[10px] text-primary mt-1.5 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> URL não reconhecida — vídeo não será exibido.</p>
                                    );
                                    return (
                                        <p className="text-[10px] text-emerald-700 mt-1.5">
                                            ✓ {info.provider}{info.id ? ` · ${info.id}` : ''}
                                        </p>
                                    );
                                })()}
                            </div>
                            {post.videoUrl?.trim() && parseVideoUrl(post.videoUrl).provider !== 'unknown' && (
                                <div>
                                    <label className="block text-[10px] font-bold text-ink-muted uppercase tracking-wider mb-1.5">Posição</label>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {[
                                            { v: 'hero', label: 'Substitui capa' },
                                            { v: 'after-hero', label: 'Após capa' },
                                            { v: 'inline', label: 'Só shortcode' },
                                        ].map((opt) => (
                                            <button
                                                type="button"
                                                key={opt.v}
                                                onClick={() => setPost(p => ({ ...p, videoPosition: opt.v as any }))}
                                                className={`px-2 py-2 text-[10px] font-bold rounded-lg transition-all ${
                                                    post.videoPosition === opt.v
                                                        ? 'bg-rose-600 text-white shadow-sm'
                                                        : 'bg-elev text-ink-muted hover:bg-border'
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
}

// ===== Multi-select de produtos com chips =====
function ProductMultiSelect({
    products,
    selected,
    onChange,
    placeholder,
}: {
    products: any[];
    selected: string[];
    onChange: (slugs: string[]) => void;
    placeholder?: string;
}) {
    const [showAdd, setShowAdd] = React.useState(false);
    const available = products.filter(p => !selected.includes(p.slug));

    function add(slug: string) {
        onChange([...selected, slug]);
        setShowAdd(false);
    }
    function remove(slug: string) {
        onChange(selected.filter(s => s !== slug));
    }
    function move(slug: string, dir: -1 | 1) {
        const idx = selected.indexOf(slug);
        if (idx < 0) return;
        const newIdx = idx + dir;
        if (newIdx < 0 || newIdx >= selected.length) return;
        const next = [...selected];
        [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
        onChange(next);
    }

    return (
        <div className="space-y-2">
            {selected.length > 0 && (
                <div className="space-y-1.5">
                    {selected.map((slug, idx) => {
                        const product = products.find(p => p.slug === slug);
                        return (
                            <div key={slug} className="flex items-center gap-2 bg-primary-soft border border-primary-soft rounded-lg p-2 px-3 group">
                                <div className="flex flex-col gap-0.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => move(slug, -1)}
                                        disabled={idx === 0}
                                        className="text-primary hover:text-primary disabled:opacity-20 leading-none text-[10px]"
                                        title="Mover pra cima"
                                    >▲</button>
                                    <button
                                        type="button"
                                        onClick={() => move(slug, 1)}
                                        disabled={idx === selected.length - 1}
                                        className="text-primary hover:text-primary disabled:opacity-20 leading-none text-[10px]"
                                        title="Mover pra baixo"
                                    >▼</button>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-xs font-bold text-primary truncate">{product?.name || slug}</p>
                                    <p className="text-[10px] text-primary font-mono truncate">{slug}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => remove(slug)}
                                    className="text-primary hover:text-red-600 opacity-50 group-hover:opacity-100 transition-opacity"
                                    title="Remover"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}

            {showAdd ? (
                <div className="border border-primary-soft rounded-lg overflow-hidden bg-white">
                    {available.length === 0 ? (
                        <div className="p-3 text-xs text-ink-muted text-center">
                            Todos os produtos já estão na lista.
                        </div>
                    ) : (
                        <ul className="max-h-48 overflow-y-auto divide-y divide-elev">
                            {available.map((p: any) => (
                                <li key={p.slug}>
                                    <button
                                        type="button"
                                        onClick={() => add(p.slug)}
                                        className="w-full text-left px-3 py-2 hover:bg-primary-soft transition-colors"
                                    >
                                        <p className="text-sm font-medium text-ink">{p.name}</p>
                                        <p className="text-[10px] text-ink-faint font-mono">{p.slug}</p>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="border-t border-elev p-2 bg-elev">
                        <button
                            type="button"
                            onClick={() => setShowAdd(false)}
                            className="w-full text-xs text-ink-muted hover:text-ink font-medium py-1"
                        >
                            Cancelar
                        </button>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => setShowAdd(true)}
                    disabled={products.length === 0}
                    className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-primary hover:text-primary hover:bg-primary-soft rounded-lg border border-dashed border-primary-soft hover:border-primary transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                >
                    <Plus className="w-3.5 h-3.5" />
                    {placeholder || 'Adicionar produto'}
                </button>
            )}
        </div>
    );
}
