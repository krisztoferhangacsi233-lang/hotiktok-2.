import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import PostCard from '../components/PostCard.jsx';

export default function PostDetail() {
  const { id } = useParams();
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get(`/posts/${id}`)
      .then((data) => setPost(data.post))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="page">
        <div className="skeleton" style={{ height: 420 }} />
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="page">
        <div className="empty card">
          <span className="empty-icon">❄</span>
          <h2>A bejegyzés nem érhető el</h2>
          <p className="muted">{error}</p>
          <Link to="/" className="btn btn-primary">
            Kezdőlap
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <PostCard post={post} onChange={setPost} onDeleted={() => window.history.back()} />
    </div>
  );
}
