import React, { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { FamilyMember, TodoItem } from '../types';

interface Props {
  todos: TodoItem[];
  members: FamilyMember[];
  isMobile?: boolean;
  onRefresh: () => void;
}

export const TodosView: React.FC<Props> = ({ todos, members, isMobile = false, onRefresh }) => {
  const [selectedMember, setSelectedMember] = useState<number | 'all' | 'household'>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState<string>('');
  const [newDue, setNewDue] = useState('');
  const [showCompleted, setShowCompleted] = useState(true);

  const addTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await api.post('/api/todos', {
      title: newTitle.trim(),
      member_id: newAssignee ? Number(newAssignee) : null,
      due_date: newDue || null,
    });
    setNewTitle('');
    setNewDue('');
    onRefresh();
  };

  const toggleTodo = async (todo: TodoItem) => {
    await api.put(`/api/todos/${todo.id}`, { completed: !todo.completed });
    onRefresh();
  };

  const removeTodo = async (id: number) => {
    await api.del(`/api/todos/${id}`);
    onRefresh();
  };

  const columns: { id: number | null; label: string; avatar: string; color: string }[] = [
    { id: null, label: 'Household', avatar: '🏡', color: '#C9A23F' },
    ...members.map((m) => ({ id: m.id, label: m.name, avatar: m.avatar, color: m.color })),
  ];

  const visibleColumns =
    selectedMember === 'all'
      ? columns
      : selectedMember === 'household'
      ? columns.filter((c) => c.id === null)
      : columns.filter((c) => c.id === selectedMember);

  return (
    <div className="stack" style={{ height: '100%', gap: isMobile ? 10 : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: isMobile ? 20 : 24 }}>
          Family To-Do Lists
        </h2>
        <label className="pill" style={isMobile ? { padding: '5px 10px', fontSize: 12 } : undefined}>
          <input type="checkbox" checked={showCompleted} onChange={(e) => setShowCompleted(e.target.checked)} />
          Show Completed
        </label>
      </div>

      {/* Quick Add Bar */}
      <form
        onSubmit={addTodo}
        className={isMobile ? 'card stack' : 'card row'}
        style={{ padding: isMobile ? 12 : 14, flexWrap: 'wrap', gap: isMobile ? 8 : undefined }}
      >
        <input
          className="input"
          style={isMobile ? { width: '100%' } : { flex: 2, minWidth: 220 }}
          placeholder="Add a task for someone or the household..."
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <div className="row" style={isMobile ? { gap: 8, width: '100%', flexWrap: 'wrap' } : { display: 'contents' }}>
          <select
            className="select"
            style={isMobile ? { flex: 1, minWidth: 120 } : { flex: 1, minWidth: 160 }}
            value={newAssignee}
            onChange={(e) => setNewAssignee(e.target.value)}
          >
            <option value="">🏡 Household</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.avatar} {m.name}
              </option>
            ))}
          </select>
          <input
            className="input"
            type="date"
            style={isMobile ? { width: 135 } : { width: 160 }}
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
          />
          <button type="submit" className="btn btn-gold" style={isMobile ? { width: '100%', justifyContent: 'center' } : undefined}>
            <Plus size={18} /> Add Task
          </button>
        </div>
      </form>

      {/* Filter Pills */}
      <div
        className="row"
        style={
          isMobile
            ? { flexWrap: 'nowrap', overflowX: 'auto', gap: 6, paddingBottom: 2, WebkitOverflowScrolling: 'touch' }
            : { flexWrap: 'wrap' }
        }
      >
        <button
          className={`pill ${selectedMember === 'all' ? 'active' : ''}`}
          style={isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : undefined}
          onClick={() => setSelectedMember('all')}
        >
          All Lists
        </button>
        <button
          className={`pill ${selectedMember === 'household' ? 'active' : ''}`}
          style={isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : undefined}
          onClick={() => setSelectedMember('household')}
        >
          🏡 Household
        </button>
        {members.map((m) => (
          <button
            key={m.id}
            className={`pill ${selectedMember === m.id ? 'active' : ''}`}
            style={isMobile ? { flexShrink: 0, padding: '5px 10px', fontSize: 12 } : undefined}
            onClick={() => setSelectedMember(m.id)}
          >
            {m.avatar} {m.name}
          </button>
        ))}
      </div>

      {/* Columns */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : `repeat(${Math.min(visibleColumns.length, 4)}, minmax(0, 1fr))`,
          gap: isMobile ? 12 : 16,
          flex: 1,
        }}
      >
        {visibleColumns.map((col) => {
          const items = todos.filter(
            (t) => t.member_id === col.id && (showCompleted || !t.completed)
          );
          const openCount = items.filter((i) => !i.completed).length;

          return (
            <div
              key={String(col.id)}
              className="card stack"
              style={{ borderTop: `4px solid ${col.color}`, padding: 16 }}
            >
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ fontWeight: 700, fontSize: 16 }}>
                  <span style={{ fontSize: 20 }}>{col.avatar}</span>
                  <span>{col.label}</span>
                </div>
                <span className="badge">{openCount} left</span>
              </div>

              <div className="stack" style={{ gap: 8 }}>
                {items.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>
                    All caught up! ✨
                  </div>
                )}
                {items.map((t) => (
                  <div
                    key={t.id}
                    className="row"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 12,
                      background: 'var(--bg)',
                      border: '1px solid var(--border)',
                      opacity: t.completed ? 0.55 : 1,
                      justifyContent: 'space-between',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTodo(t)}
                      className="row"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                        flex: 1,
                        padding: 0,
                      }}
                    >
                      <span
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 8,
                          border: `2px solid ${t.completed ? 'var(--success)' : col.color}`,
                          background: t.completed ? 'var(--success)' : 'transparent',
                          color: '#fff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {t.completed ? <Check size={16} /> : null}
                      </span>
                      <div>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            textDecoration: t.completed ? 'line-through' : 'none',
                          }}
                        >
                          {t.title}
                        </div>
                        {t.due_date && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Due {t.due_date}</div>
                        )}
                      </div>
                    </button>
                    <button
                      className="btn btn-sm"
                      style={{ minHeight: 32, padding: '0 8px' }}
                      onClick={() => removeTodo(t.id)}
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
