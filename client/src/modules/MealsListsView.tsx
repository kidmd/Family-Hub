import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Link2,
  Plus,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { api } from '../api';
import { CookingModeModal } from '../components/CookingModeModal';
import { CustomList, Ingredient, MealPlanEntry, Recipe } from '../types';

const GROCERY_CATEGORIES = [
  'Produce',
  'Dairy',
  'Meat & Deli',
  'Bakery',
  'Pantry',
  'Frozen',
  'Household',
  'Other',
];

function startOfWeekMonday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface Props {
  meals: MealPlanEntry[];
  recipes: Recipe[];
  lists: CustomList[];
  isMobile?: boolean;
  onRefresh: () => void;
}

export const MealsListsView: React.FC<Props> = ({ meals, recipes, lists, isMobile = false, onRefresh }) => {
  const [subTab, setSubTab] = useState<'meals' | 'recipes' | 'lists'>('meals');
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()));

  // Meal edit modal
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [mealName, setMealName] = useState('');
  const [mealNotes, setMealNotes] = useState('');
  const [mealIngredients, setMealIngredients] = useState<Ingredient[]>([]);
  const [ingName, setIngName] = useState('');
  const [ingCat, setIngCat] = useState('Produce');
  const [toast, setToast] = useState('');

  // Recipe add form & AI import / Cooking Mode
  const [recName, setRecName] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recIngredientsText, setRecIngredientsText] = useState('');
  const [recStepsText, setRecStepsText] = useState('');
  const [recipeUrl, setRecipeUrl] = useState('');
  const [importingRecipe, setImportingRecipe] = useState(false);
  const [cookingRecipe, setCookingRecipe] = useState<Recipe | null>(null);
  const recipePhotoRef = useRef<HTMLInputElement | null>(null);

  // Lists state
  const [activeListId, setActiveListId] = useState<number | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [newItemCat, setNewItemCat] = useState('Produce');
  const [newListName, setNewListName] = useState('');
  const [newListIcon, setNewListIcon] = useState('📝');

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + i);
      return d;
    });
  }, [weekStart]);

  const mealByDate = useMemo(() => {
    const map = new Map<string, MealPlanEntry>();
    meals.forEach((m) => map.set(m.date, m));
    return map;
  }, [meals]);

  const activeList = useMemo(() => {
    if (lists.length === 0) return null;
    return lists.find((l) => l.id === activeListId) || lists[0];
  }, [lists, activeListId]);

  const openMealModal = (date: string) => {
    const existing = mealByDate.get(date);
    setEditingDate(date);
    setMealName(existing?.meal_name || '');
    setMealNotes(existing?.notes || '');
    setMealIngredients(existing?.ingredients || []);
  };

  const applyRecipeToEditingDay = (r: Recipe) => {
    setMealName(r.name);
    setMealNotes(r.notes);
    setMealIngredients(r.ingredients || []);
  };

  const saveMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDate) return;
    await api.put(`/api/meals/${editingDate}`, {
      meal_name: mealName,
      notes: mealNotes,
      ingredients: mealIngredients,
    });
    setEditingDate(null);
    onRefresh();
  };

  const sendMealToGrocery = async (date: string) => {
    const res = await api.post<{ added: number }>(`/api/meals/${date}/send-to-grocery`);
    flash(`Added ${res.added} ingredient(s) to Hy-Vee Shopping List 🛒`);
    onRefresh();
  };

  const addListItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !newItemName.trim()) return;
    await api.post(`/api/lists/${activeList.id}/items`, {
      name: newItemName.trim(),
      category: activeList.is_grocery ? newItemCat : 'General',
    });
    setNewItemName('');
    onRefresh();
  };

  const createCustomList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    const created = await api.post<CustomList>('/api/lists', { name: newListName.trim(), icon: newListIcon });
    setNewListName('');
    setActiveListId(created.id);
    onRefresh();
  };

  return (
    <div className="stack" style={{ height: '100%' }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <button
            className={`pill ${subTab === 'meals' ? 'active' : ''}`}
            style={isMobile ? { padding: '6px 12px', fontSize: 12.5 } : undefined}
            onClick={() => setSubTab('meals')}
          >
            <UtensilsCrossed size={15} /> Weekly Meals
          </button>
          <button
            className={`pill ${subTab === 'recipes' ? 'active' : ''}`}
            style={isMobile ? { padding: '6px 12px', fontSize: 12.5 } : undefined}
            onClick={() => setSubTab('recipes')}
          >
            <BookOpen size={15} /> Recipe Box ({recipes.length})
          </button>
          {!isMobile && (
            <button className={`pill ${subTab === 'lists' ? 'active' : ''}`} onClick={() => setSubTab('lists')}>
              <ShoppingCart size={15} /> Grocery & Custom Lists
            </button>
          )}
        </div>
        {toast && <span className="badge">{toast}</span>}
      </div>

      {/* WEEKLY MEALS */}
      {subTab === 'meals' && (
        <div className="stack" style={{ gap: isMobile ? 10 : undefined }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn btn-sm"
                style={isMobile ? { padding: '0 8px' } : undefined}
                onClick={() => {
                  const d = new Date(weekStart);
                  d.setDate(d.getDate() - 7);
                  setWeekStart(d);
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="btn btn-sm"
                style={isMobile ? { padding: '0 10px', fontSize: 12 } : undefined}
                onClick={() => setWeekStart(startOfWeekMonday(new Date()))}
              >
                This Week
              </button>
              <button
                className="btn btn-sm"
                style={isMobile ? { padding: '0 8px' } : undefined}
                onClick={() => {
                  const d = new Date(weekStart);
                  d.setDate(d.getDate() + 7);
                  setWeekStart(d);
                }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <h3 style={{ margin: 0, fontSize: isMobile ? 16 : undefined }}>
              Week of {weekStart.toLocaleDateString([], { month: 'short', day: 'numeric' })}
            </h3>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr' : 'repeat(7, minmax(0, 1fr))',
              gap: isMobile ? 10 : 12,
            }}
          >
            {weekDays.map((d) => {
              const iso = toIso(d);
              const entry = mealByDate.get(iso);
              const isToday = iso === toIso(new Date());
              if (isMobile) {
                return (
                  <div
                    key={iso}
                    className="card stack"
                    style={{
                      padding: '12px 14px',
                      gap: 8,
                      borderColor: isToday ? 'var(--gold)' : 'var(--border)',
                      borderWidth: isToday ? 2 : 1,
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 800,
                          color: isToday ? 'var(--gold)' : 'var(--text-muted)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
                        {isToday ? ' · Today' : ''}
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        {entry && (
                          <button
                            className="btn btn-sm btn-gold"
                            style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                            onClick={() => {
                              const matched =
                                recipes.find((r) => r.id === entry.recipe_id) ||
                                recipes.find(
                                  (r) => r.name.toLowerCase() === entry.meal_name.toLowerCase()
                                );
                              setCookingRecipe(
                                matched || {
                                  id: entry.id,
                                  name: entry.meal_name,
                                  notes: entry.notes || '',
                                  ingredients: entry.ingredients || [],
                                  tags: '',
                                }
                              );
                            }}
                            title="Open Cooking Mode"
                          >
                            <ChefHat size={13} /> Cook
                          </button>
                        )}
                        <button
                          className="btn btn-sm"
                          style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                          onClick={() => openMealModal(iso)}
                        >
                          {entry ? 'Edit' : '+ Plan'}
                        </button>
                      </div>
                    </div>
                    {entry ? (
                      <div className="stack" style={{ gap: 4 }}>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>{entry.meal_name}</div>
                        {entry.notes && (
                          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{entry.notes}</div>
                        )}
                        {entry.ingredients.length > 0 && (
                          <div className="row" style={{ justifyContent: 'space-between', marginTop: 4, flexWrap: 'wrap', gap: 6 }}>
                            <span style={{ fontSize: 11.5, color: 'var(--gold)', fontWeight: 700 }}>
                              {entry.ingredients.length} ingredient{entry.ingredients.length === 1 ? '' : 's'}
                            </span>
                            <button
                              className="btn btn-sm btn-gold"
                              style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                              onClick={() => sendMealToGrocery(iso)}
                            >
                              <ShoppingCart size={13} /> Add to Hy-Vee
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No dinner planned</div>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={iso}
                  className="card stack"
                  style={{
                    padding: 14,
                    minHeight: 220,
                    justifyContent: 'space-between',
                    borderColor: isToday ? 'var(--gold)' : 'var(--border)',
                    borderWidth: isToday ? 2 : 1,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      {d.toLocaleDateString([], { weekday: 'short' })} · {d.getMonth() + 1}/{d.getDate()}
                    </div>
                    {entry ? (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>{entry.meal_name}</div>
                        {entry.notes && (
                          <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 0' }}>{entry.notes}</p>
                        )}
                        {entry.ingredients.length > 0 && (
                          <div style={{ fontSize: 11, color: 'var(--gold)', fontWeight: 700, marginTop: 8 }}>
                            {entry.ingredients.length} ingredients ready
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ marginTop: 18, color: 'var(--text-muted)', fontSize: 13 }}>No dinner planned</div>
                    )}
                  </div>

                  <div className="stack" style={{ gap: 6 }}>
                    <button className="btn btn-sm" onClick={() => openMealModal(iso)}>
                      {entry ? 'Edit Dinner' : '+ Plan Dinner'}
                    </button>
                    {entry && entry.ingredients.length > 0 && (
                      <button className="btn btn-sm btn-gold" onClick={() => sendMealToGrocery(iso)}>
                        <ShoppingCart size={14} /> Add to Hy-Vee
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* RECIPE BOX */}
      {subTab === 'recipes' && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="stack">
            {recipes.length === 0 && (
              <div className="card" style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                No recipes saved yet — snap a photo of a recipe card or add one on the right!
              </div>
            )}
            {recipes.map((r) => (
              <div key={r.id} className="card stack" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div className="row" style={{ gap: 12, alignItems: 'center', minWidth: 0, flex: 1 }}>
                    {r.photo_filename && (
                      <img
                        src={`/api/recipe-photos/${encodeURIComponent(r.photo_filename)}`}
                        alt={r.name}
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 10,
                          objectFit: 'cover',
                          border: '1.5px solid var(--border)',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0 }}>{r.name}</h3>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {r.ingredients.length} ingredients
                        {r.steps && r.steps.length > 0 ? ` · ${r.steps.length} steps` : ''}
                        {r.photo_filename ? ' · 📸 Photo saved' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    <button
                      className="btn btn-sm btn-gold"
                      onClick={() => setCookingRecipe(r)}
                      title="Open hands-free Cooking Mode"
                    >
                      <ChefHat size={15} /> Cook
                    </button>
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await api.del(`/api/recipes/${r.id}`);
                        onRefresh();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {r.notes && <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{r.notes}</div>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {r.ingredients.map((i, idx) => (
                    <span key={idx} className="badge">
                      {i.quantity ? `${i.quantity} ` : ''}{i.name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="stack">
            {/* AI Recipe Photo & URL Magic Importer */}
            <div className="card stack">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <h3 className="card-title">📸 AI Recipe Importer</h3>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Snap a photo of an old recipe card or cookbook page—we&apos;ll save the original
                photo and extract the ingredients &amp; steps automatically.
              </p>

              <input
                ref={recipePhotoRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setImportingRecipe(true);
                  try {
                    const dataUrl = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result || ''));
                      reader.onerror = reject;
                      reader.readAsDataURL(file);
                    });
                    const created = await api.post<Recipe>('/api/recipes/magic-import', {
                      imageBase64: dataUrl,
                      mimeType: file.type || 'image/jpeg',
                    });
                    flash(`Imported "${created.name}" with photo!`);
                    onRefresh();
                  } catch (err) {
                    flash(err instanceof Error ? err.message : 'Recipe import failed');
                  } finally {
                    setImportingRecipe(false);
                  }
                }}
              />

              <button
                type="button"
                className="btn btn-primary"
                disabled={importingRecipe}
                onClick={() => recipePhotoRef.current?.click()}
              >
                <Camera size={17} />
                {importingRecipe ? 'Reading Recipe with AI...' : 'Take / Upload Recipe Photo'}
              </button>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!recipeUrl.trim() || importingRecipe) return;
                  setImportingRecipe(true);
                  try {
                    const created = await api.post<Recipe>('/api/recipes/magic-import', {
                      url: recipeUrl.trim(),
                    });
                    setRecipeUrl('');
                    flash(`Imported "${created.name}"!`);
                    onRefresh();
                  } catch (err) {
                    flash(err instanceof Error ? err.message : 'URL import failed');
                  } finally {
                    setImportingRecipe(false);
                  }
                }}
                className="row"
                style={{ gap: 8 }}
              >
                <input
                  className="input"
                  placeholder="Or paste a recipe website URL..."
                  value={recipeUrl}
                  onChange={(e) => setRecipeUrl(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="submit" className="btn btn-gold" disabled={importingRecipe}>
                  <Link2 size={15} /> Import
                </button>
              </form>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!recName.trim()) return;
                const ingredients: Ingredient[] = recIngredientsText
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((name) => ({ name, category: 'Other' }));
                const steps = recStepsText
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean);
                await api.post('/api/recipes', {
                  name: recName.trim(),
                  notes: recNotes,
                  ingredients,
                  steps,
                });
                setRecName('');
                setRecNotes('');
                setRecIngredientsText('');
                setRecStepsText('');
                flash('Recipe saved!');
                onRefresh();
              }}
              className="card stack"
            >
              <h3 style={{ margin: 0 }}>Save New Favorite Meal</h3>
              <input
                className="input"
                placeholder="Meal name (e.g. Chicken Alfredo)..."
                value={recName}
                onChange={(e) => setRecName(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="Short notes / prep tips..."
                value={recNotes}
                onChange={(e) => setRecNotes(e.target.value)}
              />
              <textarea
                className="textarea"
                placeholder="Ingredients (one per line)..."
                value={recIngredientsText}
                onChange={(e) => setRecIngredientsText(e.target.value)}
              />
              <textarea
                className="textarea"
                placeholder="Cooking steps (one step per line)..."
                value={recStepsText}
                onChange={(e) => setRecStepsText(e.target.value)}
              />
              <button type="submit" className="btn btn-gold">
                <Plus size={16} /> Save to Recipe Box
              </button>
            </form>
          </div>
        </div>
      )}

      {/* GROCERY & CUSTOM LISTS */}
      {subTab === 'lists' && (
        <div className="stack">
          <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {lists.map((l) => (
                <button
                  key={l.id}
                  className={`pill ${activeList?.id === l.id ? 'active' : ''}`}
                  onClick={() => setActiveListId(l.id)}
                >
                  {l.icon} {l.name} ({l.items.filter((i) => !i.checked).length})
                </button>
              ))}
            </div>
            <form onSubmit={createCustomList} className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ width: 52, minHeight: 38, textAlign: 'center', padding: 4 }}
                value={newListIcon}
                onChange={(e) => setNewListIcon(e.target.value)}
              />
              <input
                className="input"
                style={{ width: 170, minHeight: 38 }}
                placeholder="New list name..."
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
              />
              <button type="submit" className="btn btn-sm">
                <Plus size={15} /> Add List
              </button>
            </form>
          </div>

          {activeList && (
            <div className="card stack">
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0 }}>
                  {activeList.icon} {activeList.name}
                </h3>
                <div className="row">
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      await api.post(`/api/lists/${activeList.id}/clear-checked`);
                      onRefresh();
                    }}
                  >
                    Clear Checked
                  </button>
                  {!activeList.is_grocery && (
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await api.del(`/api/lists/${activeList.id}`);
                        setActiveListId(null);
                        onRefresh();
                      }}
                    >
                      <Trash2 size={14} /> Delete List
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={addListItem} className="row" style={{ flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 2, minWidth: 200 }}
                  placeholder={`Add item to ${activeList.name}...`}
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                />
                {activeList.is_grocery ? (
                  <select
                    className="select"
                    style={{ width: 170 }}
                    value={newItemCat}
                    onChange={(e) => setNewItemCat(e.target.value)}
                  >
                    {GROCERY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button type="submit" className="btn btn-gold">
                  <Plus size={16} /> Add
                </button>
              </form>

              {/* Group items by category */}
              <div className="grid-2" style={{ gap: 14 }}>
                {Array.from(new Set(activeList.items.map((i) => i.category || 'General'))).map((cat) => {
                  const catItems = activeList.items.filter((i) => (i.category || 'General') === cat);
                  return (
                    <div
                      key={cat}
                      style={{
                        background: 'var(--bg)',
                        borderRadius: 14,
                        padding: 14,
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase', marginBottom: 8 }}>
                        {cat}
                      </div>
                      <div className="stack" style={{ gap: 6 }}>
                        {catItems.map((item) => (
                          <div key={item.id} className="row" style={{ justifyContent: 'space-between' }}>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.put(`/api/list-items/${item.id}`, { checked: !item.checked });
                                onRefresh();
                              }}
                              className="row"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                cursor: 'pointer',
                                padding: '6px 0',
                                flex: 1,
                                textAlign: 'left',
                                opacity: item.checked ? 0.5 : 1,
                              }}
                            >
                              <span
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: 7,
                                  border: '2px solid var(--gold)',
                                  background: item.checked ? 'var(--gold)' : 'transparent',
                                  color: '#141d38',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {item.checked ? <Check size={15} /> : null}
                              </span>
                              <span style={{ fontWeight: 600, textDecoration: item.checked ? 'line-through' : 'none' }}>
                                {item.name}
                              </span>
                            </button>
                            <button
                              className="btn btn-sm"
                              style={{ minHeight: 30, padding: '0 8px' }}
                              onClick={async () => {
                                await api.del(`/api/list-items/${item.id}`);
                                onRefresh();
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {activeList.items.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>This list is empty!</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Meal Edit Modal */}
      {editingDate && (
        <div className="modal-backdrop" onClick={() => setEditingDate(null)}>
          <form className="modal stack" onClick={(e) => e.stopPropagation()} onSubmit={saveMeal}>
            <h3 style={{ margin: 0 }}>Dinner for {editingDate}</h3>

            {recipes.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                  Quick-pick from Recipe Box:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {recipes.map((r) => (
                    <button key={r.id} type="button" className="pill" onClick={() => applyRecipeToEditingDay(r)}>
                      🍽️ {r.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <input
              className="input"
              placeholder="Dinner name (leave blank to clear)..."
              value={mealName}
              onChange={(e) => setMealName(e.target.value)}
            />
            <input
              className="input"
              placeholder="Sides / notes..."
              value={mealNotes}
              onChange={(e) => setMealNotes(e.target.value)}
            />

            <div className="stack" style={{ gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Ingredients (for 1-tap Grocery List):</div>
              <div className="row">
                <input
                  className="input"
                  placeholder="Ingredient..."
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                />
                <select className="select" style={{ width: 150 }} value={ingCat} onChange={(e) => setIngCat(e.target.value)}>
                  {GROCERY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (!ingName.trim()) return;
                    setMealIngredients([...mealIngredients, { name: ingName.trim(), category: ingCat }]);
                    setIngName('');
                  }}
                >
                  Add
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {mealIngredients.map((ing, idx) => (
                  <span key={idx} className="badge">
                    {ing.name} ({ing.category})
                    <button
                      type="button"
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700 }}
                      onClick={() => setMealIngredients(mealIngredients.filter((_, i) => i !== idx))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setEditingDate(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-gold">
                Save Dinner
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Full-Screen Hands-Free Kitchen Cooking Mode */}
      <CookingModeModal
        recipe={cookingRecipe}
        lists={lists}
        onClose={() => setCookingRecipe(null)}
        onRefresh={onRefresh}
      />
    </div>
  );
};
