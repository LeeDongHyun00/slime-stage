"""Train the pair classifier, folding the fitted scaler into its exported weights."""
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.preprocessing import StandardScaler

rows = json.loads((Path(sys.argv[1]) / 'pairs.json').read_text())


def matrix(split):
    partition = [r for r in rows if r['split'] == split]
    return np.array([r['x'] for r in partition]), np.array([r['y'] for r in partition])


x, y = matrix('train')
scaler = StandardScaler().fit(x)
clf = LogisticRegression(C=0.05, max_iter=500).fit(scaler.transform(x), y)
weights = clf.coef_[0] / scaler.scale_
bias = clf.intercept_[0] - weights @ scaler.mean_
head = dict(weights=weights.tolist(), bias=float(bias))
Path('src/scoring/weights.json').write_text(json.dumps(head, indent=2) + '\n')

metrics = {}
for split in ['train', 'validation', 'test']:
    X, Y = matrix(split)
    logits = X @ weights + bias
    assert np.allclose(logits, clf.decision_function(scaler.transform(X)))
    positive = logits >= 0
    metrics[split] = dict(
        pairs=len(Y),
        same=int(Y.sum()),
        true_positive=int(positive[Y == 1].sum()),
        true_negative=int((~positive[Y == 0]).sum()),
        accuracy=round(float(np.mean(positive == Y)), 5),
        roc_auc=round(roc_auc_score(Y, logits), 5),
    )

print(metrics)
Path('model/metrics.json').write_text(json.dumps(metrics, indent=2) + '\n')
