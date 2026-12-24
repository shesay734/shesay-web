import { FlowList } from './Home.jsx';

// tag_posts_page.dart: the posts that use one tag, newest first, in the
// Flow's list. Opened by a #tag in a post's text.
const NO_FILTERS = {};
export default function TagPosts({ tag }) {
  return (
    <div class="tag-page">
      <h1 class="page-title">#{tag}</h1>
      <FlowList filters={NO_FILTERS} tag={tag} />
    </div>
  );
}
