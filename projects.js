// Filter tabs for the homepage Projects section (static markup in index.html).
(function(){var s=document.getElementById('projects');if(!s)return;var tabs=s.querySelectorAll('.pj-tabs button'),items=s.querySelectorAll('[data-cat]');
tabs.forEach(function(b){b.addEventListener('click',function(){var f=b.dataset.f;tabs.forEach(function(t){t.setAttribute('aria-selected',t===b)});
items.forEach(function(i){i.hidden=f!=='all'&&i.dataset.cat!==f})})})})();
