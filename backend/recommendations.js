module.exports = function recommendations(weights = ["CONTENT", "PEERS", "QUALITY", "POPULARITY"].map((key, i) => {
  const weight = Number(process.env["REC_" + key] ?? [45, 30, 15, 10][i]);
  if (!Number.isFinite(weight) || weight < 0 || weight > 100) throw new Error("Invalid recommendation weight");
  return weight;
})) {
  return `WITH target AS (SELECT CAST(? AS UNSIGNED) AS uid),
events AS (
  SELECT user_id, book_id, 4 AS strength, created_at AS stamp, 'any' AS medium FROM favorites
  UNION ALL SELECT member_id, cp.book_id, 2, MAX(borrowed), 'print' FROM loans JOIN copies cp ON cp.id=copy_id GROUP BY member_id,cp.book_id
  UNION ALL SELECT user_id, book_id, GREATEST(0,rating-3)*2, updated_at, 'any' FROM reviews
  UNION ALL SELECT user_id, d.book_id, IF(completed,4,progress_percent/40), r.updated_at, d.format
    FROM reading_progress r JOIN chapters ch ON ch.id=r.chapter_id JOIN digital_editions d ON d.id=ch.edition_id
  UNION ALL SELECT user_id, book_id, 1, added_at, 'any' FROM collections k JOIN collection_items i ON k.id=i.collection_id
    WHERE k.is_public OR user_id=(SELECT uid FROM target)
), matrix AS (
  SELECT user_id, book_id, MAX(strength/(1+GREATEST(0,DATEDIFF(CURDATE(),stamp))/180)) AS w
  FROM events GROUP BY user_id,book_id
), mine AS (
  SELECT book_id,w FROM matrix JOIN target ON uid=user_id
), neighbors AS (
  SELECT m.user_id, COUNT(mine.book_id)/(COUNT(*)+(SELECT COUNT(*) FROM mine WHERE w>0)-COUNT(mine.book_id)) AS similarity
  FROM matrix m LEFT JOIN mine ON mine.book_id=m.book_id AND mine.w>0
  WHERE m.w>0 AND m.user_id<>(SELECT uid FROM target)
  GROUP BY m.user_id HAVING COUNT(mine.book_id)>0
), peers AS (
  SELECT book_id, SUM(w*LEAST(1,COALESCE(similarity,0)+IF(following_id IS NULL,0,0.2))) AS affinity
  FROM matrix LEFT JOIN neighbors USING(user_id)
  LEFT JOIN user_follows ON following_id=user_id AND follower_id=(SELECT uid FROM target)
  WHERE (similarity IS NOT NULL OR following_id IS NOT NULL)
    AND book_id NOT IN (SELECT book_id FROM mine) GROUP BY book_id
), cats AS (
  SELECT category_id, SUM(w) AS w FROM mine JOIN book_categories USING(book_id) GROUP BY category_id
), writers AS (
  SELECT author_id, SUM(w) AS w FROM mine JOIN book_authors USING(book_id) GROUP BY author_id
), signals AS (
  SELECT c.id,c.category,c.authors,c.avg_rating/5 AS quality,c.popularity/(10+c.popularity) AS demand,
    COALESCE(affinity/(2+affinity),0) AS peer,
    EXISTS(SELECT 1 FROM book_authors a JOIN author_follows af USING(author_id)
      WHERE a.book_id=c.id AND af.user_id=(SELECT uid FROM target)) AS followed,
    COALESCE((SELECT MAX(w) FROM cats JOIN book_categories USING(category_id) WHERE book_id=c.id),0) AS genre,
    COALESCE((SELECT MAX(w) FROM writers JOIN book_authors USING(author_id) WHERE book_id=c.id),0) AS writer,
    EXISTS(SELECT 1 FROM mine JOIN books b ON b.id=book_id WHERE w>0 AND b.language=c.language) AS lang,
    EXISTS(SELECT 1 FROM events JOIN target ON user_id=uid WHERE strength>0 AND
      ((medium='print' AND c.has_print) OR (medium='ebook' AND c.has_ebook) OR (medium='audiobook' AND c.has_audiobook))) AS medium_match
  FROM catalog c LEFT JOIN peers ON peers.book_id=c.id
  WHERE NOT c.archived AND NOT EXISTS(SELECT 1 FROM mine WHERE book_id=c.id)
), ranked AS (
  SELECT signals.*, ${weights[0]}*(0.35*genre/(3+genre)+0.25*writer/(3+writer)+0.2*followed+0.1*lang+0.1*medium_match)
    + ${weights[1]}*peer + ${weights[2]}*quality + ${weights[3]}*demand AS base
  FROM signals
), diverse AS (
  SELECT ranked.*,base/(1+0.12*(ROW_NUMBER() OVER(PARTITION BY category ORDER BY base DESC,id)-1)
    +0.25*(ROW_NUMBER() OVER(PARTITION BY authors ORDER BY base DESC,id)-1)) AS score FROM ranked
)
SELECT c.*, d.score,
  (EXISTS(SELECT 1 FROM mine) OR EXISTS(SELECT 1 FROM author_follows JOIN target ON user_id=uid)
   OR EXISTS(SELECT 1 FROM user_follows JOIN target ON follower_id=uid)) AS personal,
  CASE WHEN followed THEN 'followed_author' WHEN peer>0 THEN 'reader_affinity'
       WHEN genre>0 THEN 'shared_category' WHEN writer>0 THEN 'shared_author' ELSE 'catalog' END AS reason
FROM diverse d JOIN catalog c ON c.id=d.id ORDER BY d.score DESC,c.id LIMIT 12`;
};
