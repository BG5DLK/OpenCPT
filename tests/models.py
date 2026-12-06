#!/usr/bin/env python3
"""Research-only ex-Gaussian conditional likelihood; see docs/MODEL_VALIDATION.md."""
import numpy as np
from scipy.optimize import minimize
from scipy.stats import exponnorm

LIMITS = ((0, 800), (5, 500), (5, 1200))
BOUNDS = (LIMITS[0], tuple(np.log(LIMITS[1])), tuple(np.log(LIMITS[2])))
SCENARIOS = [
    ("matched-small", 60, (260, 36, 95), (950,), .05, "random"),
    ("matched-default", 360, (300, 70, 125), (950, 1250, 2200), .12, "random"),
    ("short-window", 180, (310, 55, 190), (520, 790), .10, "random"),
    ("latency-linked-omission", 360, (300, 70, 125), (950, 1250), .10, "selection"),
    ("mixed-strategy", 360, (260, 45, 110), (950, 1250), .05, "mixture"),
]


def fit(rt, limit):
    if len(rt) < 8 or np.ptp(rt) < 1 or np.any(rt < 100) or np.any(rt >= limit):
        return None
    upper, inverse = np.unique(limit, return_inverse=True)
    counts = np.bincount(inverse)

    def objective(values):
        mu, log_sigma, log_tau = values
        sigma, tau = np.exp([log_sigma, log_tau])
        shape = tau/sigma
        low = exponnorm.logcdf(100, shape, loc=mu, scale=sigma)
        high = exponnorm.logcdf(upper, shape, loc=mu, scale=sigma)
        with np.errstate(divide="ignore", invalid="ignore"):
            mass = high+np.log(-np.expm1(low-high))
        logp = exponnorm.logpdf(rt, shape, loc=mu, scale=sigma)
        return float(counts@mass-logp.sum()) if np.isfinite(mass).all() and np.isfinite(logp).all() else 1e20

    mid = float(np.median(rt))
    starts = [(max(20, mid-50), 35, 65), (max(20, mid-120), 65, 160), (max(20, mid-25), 110, 35)]
    attempts = [minimize(objective, [min(mu, 750), np.log(sigma), np.log(tau)],
                         method="L-BFGS-B", bounds=BOUNDS, options={"maxiter": 160, "ftol": 1e-9})
                for mu, sigma, tau in starts]
    eligible = [a for a in attempts if a.success and np.isfinite(a.fun) and a.fun < 1e19]
    if not eligible:
        return None
    result = min(eligible, key=lambda a: a.fun)
    estimate = np.array([result.x[0], *np.exp(result.x[1:])])
    boundary = any(abs(x-lo) < .02 or abs(x-hi) < .02 for x, (lo, hi) in zip(result.x, BOUNDS))
    return estimate, boundary


def run(seed, reps):
    rng = np.random.default_rng(seed)
    for name, n, true, limits, missing, mode in SCENARIOS:
        estimates, on_boundary, quantile_errors = [], 0, []
        mu, sigma, tau = true
        expected = exponnorm.ppf([.5, .9], tau/sigma, loc=mu, scale=sigma)
        for _ in range(reps):
            upper = rng.choice(limits, n)
            rt = rng.normal(mu, sigma, n)+rng.exponential(tau, n)
            if mode == "mixture":
                rt += 160*(rng.random(n) < .3)
            omission = np.full(n, missing)
            if mode == "selection":
                omission += .55*(rt > mu+tau)
            keep = (rt >= 100) & (rt < upper) & (rng.random(n) >= omission)
            result = fit(rt[keep], upper[keep])
            if result is None:
                continue
            estimate, boundary = result
            estimates.append(estimate)
            on_boundary += boundary
            m, sd, long = estimate
            quantile_errors.append(exponnorm.ppf([.5, .9], long/sd, loc=m, scale=sd)-expected)
        fraction = len(estimates)/reps
        rate = on_boundary/reps
        error = (np.asarray(estimates)-true)/true
        bias = np.mean(error, axis=0)
        rmse = np.sqrt(np.mean(error**2, axis=0))
        passed = mode == "random" and fraction >= .95 and rate <= .05 and np.all(abs(bias) <= .15) and np.all(rmse <= .35)
        residual = np.mean(np.abs(quantile_errors), axis=0)
        print(f"{seed} {name}: converged={len(estimates)}/{reps} boundary={on_boundary}/{reps} "
              f"bias={bias.round(3).tolist()} rmse={rmse.round(3).tolist()} "
              f"simulation_quantile_absolute_errors_ms={residual.round(1).tolist()} "
              f"gate={'PASS' if passed else 'FAIL' if mode=='random' else 'STRESS_ONLY'}")


if __name__ == "__main__":
    assert fit(np.array([]), np.array([])) is None
    assert fit(np.full(40, 400), np.full(40, 1250)) is None
    print("PASS constant and empty samples rejected")
    for phase_seed in (62001, 62002):
        run(phase_seed, 60)
