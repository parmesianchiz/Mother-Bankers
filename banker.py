"""Banker's Algorithm - core logic (pure Python, no dependencies).

Notation (per Silberschatz et al.):
    total      : total instances of each resource type          (length m)
    allocation : instances currently held by each process       (n x m)
    maximum    : maximum instances each process may ever claim  (n x m)
    need       : maximum - allocation                           (n x m)
    available  : total - sum(allocation)                        (length m)
"""

from __future__ import annotations


PBASE = 0   # processes are labelled P0, P1, ... (same as the lecture slides)


class InputError(ValueError):
    """Raised when the submitted system state is not valid."""


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _leq(a, b):
    """Vector comparison: every a[j] <= b[j]."""
    return all(x <= y for x, y in zip(a, b))


def _add(a, b):
    return [x + y for x, y in zip(a, b)]


def _sub(a, b):
    return [x - y for x, y in zip(a, b)]


def _clean_vector(values, length, label):
    if not isinstance(values, list) or len(values) != length:
        raise InputError(f"{label} must have {length} value(s).")
    out = []
    for v in values:
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        if isinstance(v, bool) or not isinstance(v, int) or v < 0:
            raise InputError(f"{label} must contain whole numbers (0 or more).")
        out.append(v)
    return out


def _clean_matrix(rows, n, m, label):
    if not isinstance(rows, list) or len(rows) != n:
        raise InputError(f"{label} must have {n} row(s).")
    return [_clean_vector(r, m, f"{label} row") for r in rows]


# --------------------------------------------------------------------------
# state
# --------------------------------------------------------------------------
def build_state(total, allocation, maximum):
    """Validate the raw input and derive Need and Available."""
    if not isinstance(total, list) or not total:
        raise InputError("Enter the total instances of each resource.")
    m = len(total)
    if m > 26:
        raise InputError("Too many resource types (max 26).")
    if not isinstance(allocation, list) or not allocation:
        raise InputError("Add at least one process.")
    n = len(allocation)
    if n > 50:
        raise InputError("Too many processes (max 50).")

    total = _clean_vector(total, m, "Total")
    allocation = _clean_matrix(allocation, n, m, "Allocation")
    maximum = _clean_matrix(maximum, n, m, "Max")

    names = [chr(65 + j) for j in range(m)]

    for i in range(n):
        for j in range(m):
            if allocation[i][j] > maximum[i][j]:
                raise InputError(
                    f"P{i + PBASE}: Allocation of {names[j]} "
                    f"({allocation[i][j]}) is greater than its Max ({maximum[i][j]})."
                )

    need = [_sub(maximum[i], allocation[i]) for i in range(n)]

    used = [sum(allocation[i][j] for i in range(n)) for j in range(m)]
    for j in range(m):
        if used[j] > total[j]:
            raise InputError(
                f"Resource {names[j]}: allocated ({used[j]}) is more than the total ({total[j]})."
            )
    available = [total[j] - used[j] for j in range(m)]

    return {
        "n": n, "m": m, "total": total,
        "allocation": allocation, "max": maximum,
        "need": need, "available": available,
    }


# --------------------------------------------------------------------------
# safety algorithm
# --------------------------------------------------------------------------
def safety_check(available, allocation, need):
    """Run the safety algorithm and record every step.

    Returns a dict:
        safe      : bool
        sequence  : list[int]   safe order of process indexes (finished ones if unsafe)
        stuck     : list[int]   processes that could never finish (empty if safe)
        steps     : list[dict]  one row per iteration (work before, released, work after)
    """
    n = len(allocation)
    work = list(available)
    finish = [False] * n
    sequence, steps = [], []

    # Each iteration: pick the lowest-numbered unfinished process whose Need <= Work,
    # let it finish, release its Allocation (Work = Work + Allocation). Repeat from the top.
    while True:
        pick = next((i for i in range(n) if not finish[i] and _leq(need[i], work)), None)
        if pick is None:
            break
        before = list(work)
        work = _add(work, allocation[pick])
        finish[pick] = True
        sequence.append(pick)
        steps.append({
            "step": len(sequence), "process": pick, "ok": True,
            "need": list(need[pick]), "work": before,
            "released": list(allocation[pick]), "work_after": list(work),
        })

    stuck = [i for i in range(n) if not finish[i]]
    for i in stuck:
        steps.append({
            "step": None, "process": i, "ok": False,
            "need": list(need[i]), "work": list(work), "released": None, "work_after": None,
            "short": [chr(65 + j) for j in range(len(work)) if need[i][j] > work[j]],
        })

    return {"safe": not stuck, "sequence": sequence, "stuck": stuck, "steps": steps}


# --------------------------------------------------------------------------
# resource-request algorithm
# --------------------------------------------------------------------------
def resource_request(state, process, request):
    """Decide whether process `process` can be granted `request` right now."""
    n, m = state["n"], state["m"]
    names = [chr(65 + j) for j in range(m)]
    if not isinstance(process, int) or not 0 <= process < n:
        raise InputError("Choose a valid process for the request.")
    request = _clean_vector(request, m, "Request")
    label = f"P{process + PBASE}"

    # Step 1: request <= need ?
    for j in range(m):
        if request[j] > state["need"][process][j]:
            return {
                "granted": False, "reason": "exceeds_need",
                "message": (f"Denied: {label} asked for {request[j]} of {names[j]} but its "
                            f"remaining need is only {state['need'][process][j]}."),
            }

    # Step 2: request <= available ?
    for j in range(m):
        if request[j] > state["available"][j]:
            return {
                "granted": False, "reason": "not_available",
                "message": (f"{label} must wait: only {state['available'][j]} of "
                            f"{names[j]} available, {request[j]} requested."),
            }

    # Step 3: pretend to allocate, then test safety.
    new_alloc = [list(r) for r in state["allocation"]]
    new_alloc[process] = _add(new_alloc[process], request)
    new_need = [list(r) for r in state["need"]]
    new_need[process] = _sub(new_need[process], request)
    new_avail = _sub(state["available"], request)

    check = safety_check(new_avail, new_alloc, new_need)
    if check["safe"]:
        return {
            "granted": True, "reason": "safe", "check": check,
            "allocation": new_alloc,
            "message": "Request granted: the system stays in a safe state.",
        }
    return {
        "granted": False, "reason": "unsafe", "check": check,
        "message": (f"Denied: granting this request to {label} would leave the "
                    f"system in an unsafe state (rolled back)."),
    }
